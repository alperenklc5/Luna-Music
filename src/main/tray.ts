import { Tray, Menu, nativeImage, BrowserWindow, app } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import type { NativeImage, MenuItemConstructorOptions } from 'electron'
import type { NowPlaying, PlayerAction } from '../shared/types'

// ─── State ────────────────────────────────────────────────────────────────────

let tray: Tray | null = null
let windowRef: BrowserWindow | null = null
let onCommand: ((action: PlayerAction, value?: number) => void) | null = null
let currentNP: NowPlaying | null = null

let lastTooltipKey = ''
let lastMenuKey = ''

// ─── Tray İkon Üretici ────────────────────────────────────────────────────────
// 32×32 RGBA buffer'dan ay hilali oluşturur.
// Dış PNG dosyası gerektirmez — nativeImage.createFromBuffer kullanır.

function createTrayIcon(): NativeImage {
  const SZ = 32
  const buf = new Uint8ClampedArray(SZ * SZ * 4)

  const cx1 = 16, cy1 = 16, r1sq = 13 * 13
  const cx2 = 20, cy2 = 12, r2sq = 11 * 11

  for (let y = 0; y < SZ; y++) {
    for (let x = 0; x < SZ; x++) {
      const d1 = (x - cx1) ** 2 + (y - cy1) ** 2
      const d2 = (x - cx2) ** 2 + (y - cy2) ** 2
      if (d1 <= r1sq && d2 > r2sq) {
        const i = (y * SZ + x) * 4
        buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 255; buf[i + 3] = 255
      }
    }
  }

  return nativeImage.createFromBuffer(Buffer.from(buf.buffer), { width: SZ, height: SZ })
}

// ─── Menu Icon Generator ─────────────────────────────────────────────────────
// 16×16 monochrome icons rendered as RGBA pixel buffers.
// White (#fff) on transparent — crisp on dark Windows context menus.

const SZ = 16

type PixelFn = (x: number, y: number) => boolean

function renderIcon(fn: PixelFn, r = 200, g = 200, b = 200): NativeImage {
  const buf = new Uint8ClampedArray(SZ * SZ * 4)
  for (let y = 0; y < SZ; y++) {
    for (let x = 0; x < SZ; x++) {
      if (fn(x, y)) {
        const i = (y * SZ + x) * 4
        buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 230
      }
    }
  }
  return nativeImage.createFromBuffer(Buffer.from(buf.buffer), { width: SZ, height: SZ })
}

// ── Geometric helpers ─────────────────────────────────────────────────────────

function inCircle(x: number, y: number, cx: number, cy: number, r: number): boolean {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

function inTriangleRight(x: number, y: number, left: number, top: number, w: number, h: number): boolean {
  // Right-pointing triangle: leftmost edge at (left, top..top+h), tip at (left+w, top+h/2)
  if (x < left || x > left + w) return false
  const cy = top + h / 2
  const halfH = (h / 2) * (1 - (x - left) / w)
  return y >= cy - halfH && y <= cy + halfH
}

function inTriangleLeft(x: number, y: number, right: number, top: number, w: number, h: number): boolean {
  // Left-pointing triangle: rightmost edge at (right, top..top+h), tip at (right-w, top+h/2)
  if (x > right || x < right - w) return false
  const cy = top + h / 2
  const halfH = (h / 2) * (1 - (right - x) / w)
  return y >= cy - halfH && y <= cy + halfH
}

function inRect(x: number, y: number, rx: number, ry: number, rw: number, rh: number): boolean {
  return x >= rx && x < rx + rw && y >= ry && y < ry + rh
}

// ── Icon definitions ──────────────────────────────────────────────────────────

// ♪ Music note — stem + flag + head
function iconMusicNote(): NativeImage {
  return renderIcon((x, y) => {
    // Note head (filled ellipse at bottom-left)
    if (inCircle(x, y, 6, 11.5, 2.8) && y >= 9) return true
    // Stem (vertical line from head up)
    if (x >= 8 && x <= 9 && y >= 3 && y <= 12) return true
    // Flag (curved stroke at top-right of stem)
    if (x >= 9 && x <= 13 && y >= 3 && y <= 5) return true
    if (x >= 11 && x <= 13 && y >= 5 && y <= 7) return true
    return false
  }, 123, 104, 238) // Luna accent
}

// ▶ Play — right-pointing triangle
function iconPlay(): NativeImage {
  return renderIcon((x, y) => inTriangleRight(x, y, 4, 3, 9, 10))
}

// ⏸ Pause — two vertical bars
function iconPause(): NativeImage {
  return renderIcon((x, y) =>
    inRect(x, y, 4, 3, 3, 10) || inRect(x, y, 9, 3, 3, 10)
  )
}

// ⏭ Next — right triangle + vertical bar
function iconNext(): NativeImage {
  return renderIcon((x, y) =>
    inTriangleRight(x, y, 2, 3, 8, 10) || inRect(x, y, 11, 3, 2, 10)
  )
}

// ⏮ Previous — vertical bar + left triangle
function iconPrev(): NativeImage {
  return renderIcon((x, y) =>
    inRect(x, y, 3, 3, 2, 10) || inTriangleLeft(x, y, 13, 3, 8, 10)
  )
}

// 🔊 Speaker — speaker cone + sound waves
function iconVolume(): NativeImage {
  return renderIcon((x, y) => {
    // Speaker body (small rect)
    if (inRect(x, y, 2, 6, 3, 4)) return true
    // Speaker cone (triangle extending right)
    if (inTriangleRight(x, y, 4, 4, 5, 8)) return true
    // Sound wave arcs (two concentric arcs on the right)
    const d1 = Math.sqrt((x - 9) ** 2 + (y - 8) ** 2)
    if (d1 >= 3.5 && d1 <= 4.5 && x > 9 && y >= 4 && y <= 12) return true
    if (d1 >= 6 && d1 <= 7 && x > 9 && y >= 2 && y <= 14) return true
    return false
  })
}

// ⊞ Window — square outline (show app)
function iconWindow(): NativeImage {
  return renderIcon((x, y) => {
    // Outer frame
    if (x >= 2 && x <= 13 && y >= 2 && y <= 13) {
      // Top bar (title bar)
      if (y >= 2 && y <= 4) return true
      // Border only
      if (x <= 3 || x >= 12 || y >= 12) return true
    }
    return false
  })
}

// × Quit — clean X shape
function iconQuit(): NativeImage {
  return renderIcon((x, y) => {
    // Two diagonal lines forming an X, centered at (8, 8)
    const dx = x - 8
    const dy = y - 8
    // Allow thickness of ~1.5px for each diagonal
    if (Math.abs(dx - dy) <= 1.2 && x >= 3 && x <= 13 && y >= 3 && y <= 13) return true
    if (Math.abs(dx + dy) <= 1.2 && x >= 3 && x <= 13 && y >= 3 && y <= 13) return true
    return false
  }, 180, 80, 80) // Subtle red tint
}

// Cache icons — they never change
let _icons: {
  note: NativeImage
  play: NativeImage
  pause: NativeImage
  next: NativeImage
  prev: NativeImage
  volume: NativeImage
  window: NativeImage
  quit: NativeImage
} | null = null

function getIcons() {
  if (!_icons) {
    _icons = {
      note: iconMusicNote(),
      play: iconPlay(),
      pause: iconPause(),
      next: iconNext(),
      prev: iconPrev(),
      volume: iconVolume(),
      window: iconWindow(),
      quit: iconQuit(),
    }
  }
  return _icons
}

// ─── Yardımcılar ──────────────────────────────────────────────────────────────

/** 0-100 ses seviyesini görsel bar'a çevirir: ████░ 70% */
function volumeBar(vol: number): string {
  const clamped = Math.max(0, Math.min(100, vol))
  const filled = Math.round(clamped / 20) // 0-5 blok
  return '█'.repeat(filled) + '░'.repeat(5 - filled) + `  ${clamped}%`
}

function showWindow(): void {
  if (!windowRef || windowRef.isDestroyed()) return
  windowRef.show()
  windowRef.focus()
}

// ─── Context Menu Oluşturucu ──────────────────────────────────────────────────

function buildContextMenu(): Menu {
  const np = currentNP
  const isPlaying = np?.isPlaying ?? false
  const title = np?.title || 'Not Playing'
  const artist = np?.artist || ''
  const volume = np?.volume ?? 100
  const icons = getIcons()

  const template: MenuItemConstructorOptions[] = [
    // ── Now playing info ─────────────────────────────────────────────────────
    {
      label: `  ${title}`,
      icon: icons.note,
      enabled: false,
    },
    ...(artist
      ? [{ label: `     ${artist}`, enabled: false } as MenuItemConstructorOptions]
      : []),
    { type: 'separator' },

    // ── Playback controls ────────────────────────────────────────────────────
    {
      label: isPlaying ? '  Pause' : '  Play',
      icon: isPlaying ? icons.pause : icons.play,
      click: () => onCommand?.('toggle-play'),
    },
    {
      label: '  Next',
      icon: icons.next,
      click: () => onCommand?.('next'),
    },
    {
      label: '  Previous',
      icon: icons.prev,
      click: () => onCommand?.('previous'),
    },
    { type: 'separator' },

    // ── Volume submenu ───────────────────────────────────────────────────────
    {
      label: `  Volume  ${volumeBar(volume)}`,
      icon: icons.volume,
      submenu: [
        { label: '   0%', click: () => onCommand?.('set-volume', 0) },
        { label: '  25%', click: () => onCommand?.('set-volume', 25) },
        { label: '  50%', click: () => onCommand?.('set-volume', 50) },
        { label: '  75%', click: () => onCommand?.('set-volume', 75) },
        { label: ' 100%', click: () => onCommand?.('set-volume', 100) },
      ],
    },
    { type: 'separator' },

    // ── Window & quit ────────────────────────────────────────────────────────
    {
      label: '  Show Luna Music',
      icon: icons.window,
      click: showWindow,
    },
    {
      label: '  Quit',
      icon: icons.quit,
      click: () => app.quit(),
    },
  ]

  return Menu.buildFromTemplate(template)
}

// ─── Menu Yenileme (gerekirse) ────────────────────────────────────────────────

function rebuildMenuIfNeeded(): void {
  if (!tray) return
  const np = currentNP
  const key = `${np?.title}||${np?.artist}||${np?.isPlaying ? '1' : '0'}||${np?.volume ?? 100}`
  if (key === lastMenuKey) return
  lastMenuKey = key
  tray.setContextMenu(buildContextMenu())
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * System tray'i başlat.
 * @param win       Ana BrowserWindow (göster/gizle için)
 * @param commandCb Player komutlarını ytmView'a iletecek callback
 */
export function initTray(
  win: BrowserWindow,
  commandCb: (action: PlayerAction, value?: number) => void,
): void {
  if (tray) {
    console.warn('[Luna] initTray: tray zaten mevcut — destroyTray() çağrılmadı')
    return
  }

  windowRef = win
  onCommand = commandCb

  // Production: use bundled tray.ico (Windows) / tray.png (Linux); dev: fallback to generated RGBA icon
  let icon: NativeImage
  if (app.isPackaged) {
    const iconFile = process.platform === 'win32' ? 'tray.ico' : 'tray.png'
    const icoPath = join(process.resourcesPath, 'icons', iconFile)
    if (existsSync(icoPath)) {
      icon = nativeImage.createFromPath(icoPath)
    } else {
      icon = createTrayIcon()
    }
  } else {
    icon = createTrayIcon()
  }
  tray = new Tray(icon)

  tray.setToolTip('Luna Music')
  tray.setContextMenu(buildContextMenu())

  // Sol tık → pencereyi öne getir
  tray.on('click', showWindow)

  // Çift tık → pencereyi göster (Windows tray standardı)
  tray.on('double-click', showWindow)

  console.log('[Luna] System tray başlatıldı')
}

/**
 * NowPlaying güncellendiğinde tray tooltip ve context menüsünü güncelle.
 * now-playing:changed handler'dan her çağrıldığında tetiklenir.
 */
export function updateTray(np: NowPlaying): void {
  currentNP = np
  if (!tray) return

  // Tooltip: yalnızca şarkı/sanatçı değişince güncelle
  const tooltipKey = `${np.title}||${np.artist}`
  if (tooltipKey !== lastTooltipKey) {
    lastTooltipKey = tooltipKey
    const tooltip = np.title
      ? `Luna Music — ${np.title}${np.artist ? ` - ${np.artist}` : ''}`
      : 'Luna Music'
    tray.setToolTip(tooltip)
  }

  // Context menu: ilgili state değişince yeniden kur
  rebuildMenuIfNeeded()
}

/**
 * Tray'i yok et.
 * App quit'ten önce veya pencere yeniden oluşturulduğunda çağrılır.
 */
export function destroyTray(): void {
  if (tray) {
    tray.destroy()
    tray = null
    windowRef = null
    onCommand = null
    currentNP = null
    lastTooltipKey = ''
    lastMenuKey = ''
    console.log('[Luna] System tray yok edildi')
  }
}
