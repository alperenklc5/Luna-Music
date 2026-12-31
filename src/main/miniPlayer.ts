import { BrowserWindow, screen, app } from 'electron'
import { join } from 'path'
import { writeFileSync, readFileSync, existsSync } from 'fs'

// ─── Luna Music — Mini Player Manager ────────────────────────────────────────
// Mini player ayrı bir BrowserWindow'dur:
//   - always-on-top, frameless, transparent (glassmorphism için)
//   - skipTaskbar: görev çubuğunda görünmez
//   - Pozisyon JSON dosyasında persist edilir
//   - Ctrl+M ve ✕ butonu ile ana pencereye dönülür

// ─── State ────────────────────────────────────────────────────────────────────

let miniWin: BrowserWindow | null = null
let mainWinRef: BrowserWindow | null = null

/** Main process'in mini player state değişimlerini bildirmesi için callback */
let onStateChangedCb: ((isOpen: boolean) => void) | null = null

export function setMiniPlayerStateCallback(cb: (isOpen: boolean) => void): void {
  onStateChangedCb = cb
}

// ─── Pozisyon Persist ─────────────────────────────────────────────────────────

interface SavedPosition {
  x: number
  y: number
}

function getPositionFile(): string {
  // app.getPath('userData') — app.whenReady() sonrası çağrılabilir
  return join(app.getPath('userData'), 'luna-mini-pos.json')
}

function loadSavedPosition(): SavedPosition | null {
  try {
    const file = getPositionFile()
    if (!existsSync(file)) return null
    const raw = readFileSync(file, 'utf-8')
    const parsed = JSON.parse(raw) as SavedPosition
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

/** Debounce timer — çok sık yazma işlemini önle */
let saveTimer: ReturnType<typeof setTimeout> | null = null

function savePosition(x: number, y: number): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      writeFileSync(getPositionFile(), JSON.stringify({ x, y }), 'utf-8')
    } catch (err) {
      console.error('[Luna MiniPlayer] Pozisyon kaydedilemedi:', err)
    }
  }, 500)
}

/** Ekranın sağ alt köşesi (varsayılan) */
function getDefaultPosition(): { x: number; y: number } {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  return {
    x: Math.max(0, width - 380),   // 350px + 30px sağ margin
    y: Math.max(0, height - 120),  // 80px + 40px alt margin
  }
}

/** Pozisyonun ekran sınırları içinde olduğunu doğrula */
function clampToScreen(x: number, y: number): { x: number; y: number } {
  const displays = screen.getAllDisplays()
  // Herhangi bir ekranın çalışma alanında görünüyorsa geçerli say
  const isVisible = displays.some((d) => {
    const wa = d.workArea
    return (
      x < wa.x + wa.width - 50 &&
      x > wa.x - 300 &&
      y < wa.y + wa.height - 30 &&
      y > wa.y - 30
    )
  })
  if (!isVisible) return getDefaultPosition()
  return { x, y }
}

// ─── Pencere Yaşam Döngüsü ────────────────────────────────────────────────────

/** Mini player'ı oluştur ve göster */
export function openMiniPlayer(mainWin: BrowserWindow): void {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.focus()
    return
  }

  mainWinRef = mainWin

  // Başlangıç pozisyonunu belirle
  const saved = loadSavedPosition()
  const pos = saved ? clampToScreen(saved.x, saved.y) : getDefaultPosition()

  const preloadPath = join(__dirname, '../preload/mini.js')
  console.log(`[Luna MiniPlayer] Pencere oluşturuluyor — preload: ${preloadPath}`)

  miniWin = new BrowserWindow({
    width: 350,
    height: 80,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,         // Glassmorphism için — backdrop-filter CSS'de
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,         // Görev çubuğunda görünmesin
    hasShadow: false,          // CSS box-shadow kullanılıyor (transparent ile daha güvenilir)
    roundedCorners: true,
    focusable: true,
    show: false,               // ready-to-show'a kadar gizle (parlama önleme)
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  })

  // ── Içerik yükle ─────────────────────────────────────────────────────────
  const isDev = !app.isPackaged

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    const url = `${process.env['ELECTRON_RENDERER_URL']}/miniPlayer/index.html`
    console.log(`[Luna MiniPlayer] Dev URL yükleniyor: ${url}`)
    miniWin.loadURL(url).catch((err) =>
      console.error('[Luna MiniPlayer] loadURL hatası:', err),
    )
  } else {
    const file = join(__dirname, '../renderer/miniPlayer/index.html')
    console.log(`[Luna MiniPlayer] Dosya yükleniyor: ${file}`)
    miniWin.loadFile(file).catch((err) =>
      console.error('[Luna MiniPlayer] loadFile hatası:', err),
    )
  }

  // ── Hazır olunca göster ───────────────────────────────────────────────────
  miniWin.once('ready-to-show', () => {
    miniWin?.show()
    console.log('[Luna MiniPlayer] Hazır — gösteriliyor')
  })

  // ── Taşıma olayı — pozisyonu kaydet ──────────────────────────────────────
  miniWin.on('moved', () => {
    if (!miniWin || miniWin.isDestroyed()) return
    const [x, y] = miniWin.getPosition()
    savePosition(x, y)
  })

  // ── Pencere kapatılınca temizlik ──────────────────────────────────────────
  miniWin.on('closed', () => {
    console.log('[Luna MiniPlayer] Kapatıldı')
    miniWin = null
    // Ana pencereyi geri getir
    if (mainWinRef && !mainWinRef.isDestroyed()) {
      mainWinRef.show()
      mainWinRef.focus()
    }
    onStateChangedCb?.(false)
  })

  // Ana pencereyi gizle
  if (!mainWin.isDestroyed()) {
    mainWin.hide()
  }

  onStateChangedCb?.(true)
  console.log('[Luna MiniPlayer] Açıldı, ana pencere gizlendi')
}

/** Mini player'ı kapat */
export function closeMiniPlayer(): void {
  if (!miniWin || miniWin.isDestroyed()) {
    // Mini player kapalı — ana pencereyi yine de göster (güvenlik)
    if (mainWinRef && !mainWinRef.isDestroyed()) {
      mainWinRef.show()
      mainWinRef.focus()
    }
    return
  }
  miniWin.destroy() // closed event'i tetikler → cleanup + ana pencere göster
}

/** Toggle: açıksa kapat, kapalıysa aç */
export function toggleMiniPlayer(mainWin: BrowserWindow): void {
  if (miniWin && !miniWin.isDestroyed()) {
    closeMiniPlayer()
  } else {
    openMiniPlayer(mainWin)
  }
}

/** Mini player'ın şu an açık olup olmadığı */
export function isMiniPlayerOpen(): boolean {
  return !!miniWin && !miniWin.isDestroyed()
}

/**
 * Uygulama kapanırken çağrılır.
 * isQuitting = true olunca mini player'ı önce destroy et ki closed event'i tetiklensin
 * ve mainWin.show() çağrılmasın (zaten kapanıyor).
 */
export function destroyMiniPlayer(): void {
  if (miniWin && !miniWin.isDestroyed()) {
    // closed event'te mainWinRef.show() çağrılmaması için önce ref'i temizle
    mainWinRef = null
    miniWin.destroy()
    miniWin = null
    console.log('[Luna MiniPlayer] Uygulama kapanışında yok edildi')
  }
}
