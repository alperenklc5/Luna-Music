import { app, BrowserWindow, BrowserView, ipcMain, nativeTheme, shell } from 'electron'
import { join } from 'path'
import logger, { installGlobalErrorHandlers } from './logger'
import ytmOverrideCSSRaw from './styles/ytmusic-override.css?raw'
import {
  registerIpcHandlers,
  unregisterIpcHandlers,
  setThumbarUpdateCallback,
  setTrayUpdateCallback,
  setNotificationCallback,
  setMiniPlayerToggleCallback,
  setMiniPlayerCloseCallback,
  setLoginOpenCallback,
} from './ipc/index'
import {
  registerMediaKeys,
  unregisterMediaKeys,
  setupThumbar,
  updateThumbar,
  registerMiniPlayerShortcut,
  unregisterMiniPlayerShortcut,
} from './shortcuts'
import { initTray, updateTray, destroyTray } from './tray'
import { showTrackNotification } from './notifications'
import {
  toggleMiniPlayer,
  closeMiniPlayer,
  destroyMiniPlayer,
  setMiniPlayerStateCallback,
} from './miniPlayer'
import { initInnerTubeParser, injectInnerTubeInterceptor, setYtmWebContents } from './innertube'
import { YouTubeMusicService } from './services/YouTubeMusicService'
import { injectAudioEngine, applyEQSettings } from './audio'
import { initStore, getAllSettings, setSetting, closeStore } from './store'
import { initAutoUpdater } from './updater'

// ─── EPIPE Guard ─────────────────────────────────────────────────────────────
// In dev mode electron-vite may close stdout/stderr before the Electron process
// finishes logging. An EPIPE on those streams is harmless — swallow it instead
// of letting it crash the app with "A JavaScript error occurred in the main process".

process.stdout?.on?.('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') return
  throw err
})
process.stderr?.on?.('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') return
  throw err
})

// ─── Global Error Handlers ───────────────────────────────────────────────────
installGlobalErrorHandlers()

// ─── User-Agent ───────────────────────────────────────────────────────────────
// Strip the Electron identifier from the default UA string. This keeps the real
// Chromium version intact (no fake version numbers) while removing the "Electron"
// token that Google detects to block OAuth flows.
// Must run before app.whenReady() — this is the only UA override in the app.
app.userAgentFallback = app.userAgentFallback
  .replace(`Electron/${process.versions.electron}`, '')
  .replace('electron', '')
  .trim()
  .replace(/\s+/g, ' ')

// ─── Sabitler ─────────────────────────────────────────────────────────────────

const YOUTUBE_MUSIC_URL = 'https://music.youtube.com'

const ALLOWED_DOMAINS = [
  'music.youtube.com',
  'accounts.google.com',
  'accounts.youtube.com',
  'www.google.com',
  'youtube.com',
]

// ─── State ────────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let ytmView: BrowserView | null = null
let ytmService: YouTubeMusicService | null = null

/**
 * isQuitting: app.quit() çağrıldığında true olur.
 * mainWindow.on('close') handler bu flag'i kontrol eder:
 *   - false → pencere kapatılmaz, tray'e gizlenir (close-to-tray)
 *   - true  → pencere gerçekten kapatılır (app çıkışı)
 */
let isQuitting = false

/**
 * isLoginMode: user clicked "Sign in" → ytmView is visible and showing the
 * Google login page. When did-navigate lands on music.youtube.com we know
 * login is complete — we hide ytmView and send auth:login-complete.
 */
let isLoginMode = false

// ─── BrowserView Bounds ───────────────────────────────────────────────────────
// Normal mode: off-screen. React UI provides all visible content.
// Login mode:  fills the window content area so the user can interact with
//              the Google login page inside ytmView.

const TITLEBAR_H = 44

function updateViewBounds(): void {
  if (!mainWindow || !ytmView || mainWindow.isDestroyed()) return

  if (isLoginMode) {
    const [w, h] = mainWindow.getContentSize()
    ytmView.setBounds({ x: 0, y: TITLEBAR_H, width: w, height: Math.max(0, h - TITLEBAR_H) })
  } else {
    ytmView.setBounds({ x: -10000, y: -10000, width: 1280, height: 800 })
  }
}

// ─── Login Show / Hide ────────────────────────────────────────────────────────

function showLoginView(): void {
  if (!mainWindow || !ytmView || mainWindow.isDestroyed()) return
  console.log('[Luna] Login view gösteriliyor — accounts.google.com yükleniyor')
  isLoginMode = true
  updateViewBounds()
  ytmView.webContents.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com')
}

function hideLoginView(): void {
  if (!mainWindow || !ytmView || mainWindow.isDestroyed()) return
  console.log('[Luna] Login view gizleniyor')
  isLoginMode = false
  updateViewBounds()
}

// ─── Navigation State ─────────────────────────────────────────────────────────

function sendNavState(): void {
  if (!mainWindow || !ytmView || mainWindow.isDestroyed()) return
  // canGoBack: watch (Now Playing) sayfalarını atlayarak geriye gidecek
  // bir browse sayfası var mı kontrol et
  let canGoBack = false
  const history = ytmView.webContents.navigationHistory
  if (history && typeof history.getActiveIndex === 'function') {
    const currentIndex = history.getActiveIndex()
    for (let i = currentIndex - 1; i >= 0; i--) {
      const entry = history.getEntryAtIndex(i)
      if (entry && !entry.url.includes('/watch')) {
        canGoBack = true
        break
      }
    }
  } else {
    canGoBack = ytmView.webContents.canGoBack()
  }
  mainWindow.webContents.send('navigation:state-changed', {
    canGoBack,
    canGoForward: ytmView.webContents.canGoForward(),
  })
}

// ─── YouTubeMusicService — Cookie Extraction ──────────────────────────────────

/**
 * Check whether ytmView's session has any auth cookies (indicates logged-in state).
 */
async function hasAuthCookies(): Promise<boolean> {
  if (!ytmView || ytmView.webContents.isDestroyed()) return false
  try {
    const cookies = await ytmView.webContents.session.cookies.get({
      url: 'https://music.youtube.com',
    })
    return cookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PSID')
  } catch {
    return false
  }
}

// ─── YTM CSS Injection ──────────────────────────────────────────────────────────

// insertCSS() returns a key that can be used with removeInsertedCSS().
// We track it to prevent re-injection on SPA navigation (CSS persists across
// did-navigate-in-page events — re-injecting accumulates duplicate rules).
let _injectedCSSKey: string | null = null

async function injectYTMStyles(webContents: Electron.WebContents, force = false): Promise<void> {
  if (!ytmOverrideCSSRaw) return
  // Guard: CSS already injected and this is not a full page reload
  if (_injectedCSSKey && !force) {
    return
  }
  try {
    _injectedCSSKey = await webContents.insertCSS(ytmOverrideCSSRaw)
    console.log(`[Luna] YTM override CSS enjekte edildi (${ytmOverrideCSSRaw.length} karakter)`)
  } catch (err) {
    console.error('[Luna] CSS injection hatası:', err)
  }
}

// ─── YouTubeMusicService — Init & Data Push ───────────────────────────────────

/**
 * Initialize the YouTubeMusicService with the current ytmView session cookies.
 * Called after did-finish-load when auth cookies are detected, and after login.
 */
async function initYtmService(): Promise<void> {
  console.log('[Luna] YouTubeMusicService başlatılıyor...')

  if (!ytmView || ytmView.webContents.isDestroyed()) {
    console.warn('[Luna] initYtmService: ytmView hazır değil, atlanıyor')
    return
  }

  if (!ytmService) {
    ytmService = new YouTubeMusicService(ytmView.webContents.session)
  }

  await ytmService.initialize()

  if (ytmService.isReady) {
    console.log('[Luna] YouTubeMusicService hazır — initial data yükleniyor')
    await loadInitialData()
  } else {
    console.warn('[Luna] YouTubeMusicService hazır değil — initial data yüklenemedi')
  }
}

/**
 * Push fresh home feed, playlists, and user info to the renderer.
 * Called after service init and after login completion.
 */
async function loadInitialData(): Promise<void> {
  if (!ytmService || !ytmService.isReady) {
    console.warn('[Luna] loadInitialData: service hazır değil, atlanıyor')
    return
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    console.warn('[Luna] loadInitialData: mainWindow yok, atlanıyor')
    return
  }

  console.log('[Luna] loadInitialData: homeFeed + playlists + user paralel alınıyor...')

  const [homeFeedResult, playlistsResult, userResult] = await Promise.allSettled([
    ytmService.getHomeFeed(),
    ytmService.getLibraryPlaylists(),
    ytmService.getCurrentUser(),
  ])

  // ── Home Feed ─────────────────────────────────────────────────────────────
  if (homeFeedResult.status === 'fulfilled') {
    const homeFeed = homeFeedResult.value
    if ('error' in homeFeed) {
      console.error('[Luna] loadInitialData: homeFeed hatası:', homeFeed.error)
    } else {
      console.log(`[Luna] loadInitialData: ${homeFeed.length} home section alındı`)
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('yt-data:home-feed-updated', homeFeed)
      }
    }
  } else {
    console.error('[Luna] loadInitialData: homeFeed rejected:', homeFeedResult.reason)
  }

  // ── Playlists ─────────────────────────────────────────────────────────────
  if (playlistsResult.status === 'fulfilled') {
    const playlists = playlistsResult.value
    if ('error' in playlists) {
      console.error('[Luna] loadInitialData: playlists hatası:', playlists.error)
    } else {
      console.log(`[Luna] loadInitialData: ${playlists.length} playlist alındı`)
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('yt-data:playlists-updated', playlists)
      }
    }
  } else {
    console.error('[Luna] loadInitialData: playlists rejected:', playlistsResult.reason)
  }

  // ── User Info ─────────────────────────────────────────────────────────────
  if (userResult.status === 'fulfilled') {
    const user = userResult.value
    console.log('[Luna] loadInitialData: user:', user?.name ?? '(null)')
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('yt-data:user-updated', user)
    }
  } else {
    console.error('[Luna] loadInitialData: user rejected:', userResult.reason)
  }
}

// ─── Pencere Oluşturma ────────────────────────────────────────────────────────

/** Linux .ico desteklemez; paketli sürümde ikon resources/icons altındadır. */
function getWindowIconPath(): string {
  if (process.platform === 'win32') return join(__dirname, '../../assets/icons/icon.ico')
  return app.isPackaged
    ? join(process.resourcesPath, 'icons', 'icon.png')
    : join(__dirname, '../../assets/icons/icon.png')
}

function createWindow(): void {
  console.log('[Luna] createWindow() başlatılıyor...')
  nativeTheme.themeSource = 'dark'

  // ── Restore saved window bounds ───────────────────────────────────────────
  const savedSettings = getAllSettings()
  const savedWindow = savedSettings.window
  const windowOpts: Electron.BrowserWindowConstructorOptions = {
    width: savedWindow.width || 1280,
    height: savedWindow.height || 800,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hidden',
    // Linux'ta titleBarStyle her masaüstünde uygulanmaz — çift başlık çubuğunu önle
    ...(process.platform === 'linux' ? { frame: false } : {}),
    backgroundColor: '#0B0B10',
    show: false,
    icon: getWindowIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      sandbox: false,
      // V8 code cache: hızlandırılmış başlatma (preload script'leri cache'lenir)
      v8CacheOptions: 'bypassHeatCheck',
    },
  }
  if (savedWindow.x !== null && savedWindow.y !== null) {
    windowOpts.x = savedWindow.x
    windowOpts.y = savedWindow.y
  }

  // ── Ana BrowserWindow: React renderer (tam UI) ────────────────────────────
  mainWindow = new BrowserWindow(windowOpts)

  // Restore maximized state after creation
  if (savedWindow.isMaximized) {
    mainWindow.maximize()
  }

  // ── Renderer yükle (React — tam Luna UI) ──────────────────────────────────
  const isDev = !app.isPackaged
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    console.log('[Luna] Renderer dev URL yükleniyor:', process.env['ELECTRON_RENDERER_URL'])
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // ── BrowserView: YouTube Music ────────────────────────────────────────────
  const ytmPreloadPath = join(__dirname, '../preload/ytm.js')
  console.log('[Luna] ytmView oluşturuluyor, preload:', ytmPreloadPath)

  ytmView = new BrowserView({
    webPreferences: {
      preload: ytmPreloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      sandbox: false,
      // No partition → defaultSession, shared automatically with any login window
      backgroundThrottling: false,
    },
  })

  mainWindow.setBrowserView(ytmView)
  ytmView.setAutoResize({ width: false, height: false })

  console.log('[Luna] ytmView oluşturuldu (defaultSession, UA: userAgentFallback)')

  // ── did-navigate — nav state + login detection ────────────────────────────
  ytmView.webContents.on('did-navigate', (_e, url) => {
    sendNavState()

    if (isLoginMode) {
      try {
        const { hostname } = new URL(url)

        // Google login may redirect to youtube.com instead of music.youtube.com.
        // Detect both and redirect ytmView to music.youtube.com if needed.
        if (hostname === 'www.youtube.com' || hostname === 'youtube.com') {
          console.log('[Luna] Login sonrası youtube.com\'a yönlendirildi — music.youtube.com\'a redirect ediliyor')
          hideLoginView()
          if (!ytmView.webContents.isDestroyed()) {
            ytmView.webContents.loadURL('https://music.youtube.com')
          }

          // Give YTM a moment to settle, then refresh
          setTimeout(async () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('auth:login-complete')
            }
            if (ytmView && !ytmView.webContents.isDestroyed()) {
              ytmView.webContents.send('user-info:request')
              ytmView.webContents.send('playlists:request')
              ytmView.webContents.send('home-feed:request')
            }
            console.log('[Luna] Login sonrası youtubei.js service cookie\'leri yenileniyor...')
            if (ytmService) {
              await ytmService.refreshCookies()
              if (ytmService.isReady) {
                await loadInitialData()
              }
            } else {
              await initYtmService()
            }
          }, 3000)
        } else if (hostname === 'music.youtube.com') {
          console.log('[Luna] Login tamamlandı — ytmView gizleniyor, renderer bilgilendiriliyor')
          hideLoginView()

          // Give YTM a moment to settle, then refresh service cookies and push fresh data
          setTimeout(async () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('auth:login-complete')
            }
            // Refresh legacy DOM-based data channels
            if (ytmView && !ytmView.webContents.isDestroyed()) {
              ytmView.webContents.send('user-info:request')
              ytmView.webContents.send('playlists:request')
              ytmView.webContents.send('home-feed:request')
            }
            // Refresh youtubei.js service with new cookies
            console.log('[Luna] Login sonrası youtubei.js service cookie\'leri yenileniyor...')
            if (ytmService) {
              await ytmService.refreshCookies()
              if (ytmService.isReady) {
                await loadInitialData()
              }
            } else {
              await initYtmService()
            }
          }, 3000)
        }
      } catch {
        // Geçersiz URL — yoksay
      }
    }
  })

  ytmView.webContents.on('did-finish-load', async () => {
    sendNavState()

    // Full page load resets all injected CSS — force re-inject
    _injectedCSSKey = null
    await injectYTMStyles(ytmView!.webContents, true)

    // Inject the InnerTube fetch/XHR interceptor into the PAGE's JS context.
    // Must be done after every full page load (not SPA navigation — the
    // guard in the script prevents double-installation there).
    injectInnerTubeInterceptor(ytmView!.webContents)
    console.log('[Luna] InnerTube interceptor injection triggered (did-finish-load)')

    // Inject audio engine (EQ + stereo widening + sound enhancement)
    // MutationObserver mode — no polling, attaches as soon as <video> exists
    injectAudioEngine(ytmView!.webContents)
    console.log('[Luna] Audio engine injection triggered (did-finish-load)')

    // Apply saved audio settings — 500ms delay (MutationObserver needs a tick to find video)
    setTimeout(() => {
      if (!ytmView || ytmView.webContents.isDestroyed()) return
      try {
        const settings = getAllSettings()
        const pb = settings.playback
        const se = pb.soundEnhancement
        applyEQSettings(
          ytmView!.webContents,
          pb.eqEnabled,
          pb.eqCustomBands,
          se.preampGain,
          se.bassBoost,
          se.bassBoostGain,
          se.loudnessNorm,
          se.stereoWidening,
          se.stereoWideningAmount,
          se.crossfeedEnabled,
          se.crossfeedAmount,
          se.haasEffectEnabled,
          se.haasDelayMs,
          se.crossfadeEnabled,
          se.crossfadeDuration,
        )
        console.log('[Luna] Saved EQ/audio settings applied')
      } catch (err) {
        console.error('[Luna] Failed to apply saved EQ settings:', err)
      }
    }, 500)

    // Initialize YouTubeMusicService if we have auth cookies.
    // We wait a short moment for cookies to be set by YTM's initial page load.
    if (!isLoginMode) {
      setTimeout(async () => {
        const hasAuth = await hasAuthCookies()
        if (hasAuth) {
          if (!ytmService || !ytmService.isReady) {
            await initYtmService()
          } else {
            // Already initialized — just reload data (e.g. after hard refresh)
            console.log('[Luna] did-finish-load: service zaten hazır, initial data yenileniyor')
            await loadInitialData()
          }
        } else {
          console.log('[Luna] did-finish-load: auth cookie yok — kullanıcı giriş yapmamış')
        }
      }, 2000)
    }
  })

  ytmView.webContents.on('did-navigate-in-page', () => {
    sendNavState()
    // CSS persists across SPA navigation — guard prevents re-injection
    // (insertCSS'd rules survive did-navigate-in-page, only reset on full load)
    injectYTMStyles(ytmView!.webContents)
    // SPA navigation: the guard stops double-injection but we still call to
    // re-inject if the renderer was somehow reset (hard refresh via SPA).
    injectInnerTubeInterceptor(ytmView!.webContents)
  })

  if (isDev) {
    console.log('[Luna] Dev modu: ytmView DevTools açılıyor (ayrı pencere)')
    ytmView.webContents.openDevTools({ mode: 'detach' })
  }

  // ── IPC Handler'ları loadURL'dan önce kaydet ──────────────────────────────
  registerIpcHandlers(mainWindow, ytmView, () => ytmService)
  console.log('[Luna] IPC handler\'lar register edildi')

  // ── InnerTube parser'ı başlat (mainWindow referansını ver) ────────────────
  initInnerTubeParser(mainWindow)
  setYtmWebContents(ytmView!.webContents)
  console.log('[Luna] InnerTube parser başlatıldı')

  // ── Login callback — auth:open-login IPC'si bu fonksiyonu çağırır ─────────
  setLoginOpenCallback(showLoginView)

  // ── Callback'leri bağla ───────────────────────────────────────────────────

  setThumbarUpdateCallback((isPlaying: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed() && ytmView) {
      updateThumbar(mainWindow, ytmView, isPlaying)
    }
  })

  setTrayUpdateCallback((np) => {
    updateTray(np)
  })

  setNotificationCallback((np) => {
    showTrackNotification(np, mainWindow).catch((err) => {
      console.error('[Luna] Bildirim gönderilemedi:', err)
    })
  })

  setMiniPlayerToggleCallback(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      toggleMiniPlayer(mainWindow)
    }
  })

  setMiniPlayerCloseCallback(() => {
    closeMiniPlayer()
  })

  setMiniPlayerStateCallback((isOpen: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mini-player:state', isOpen)
    }
  })

  // ── Global media key'leri kaydet ─────────────────────────────────────────
  console.log('[Luna] Global media key\'ler register ediliyor...')
  registerMediaKeys(ytmView)

  // ── YouTube Music yükle ───────────────────────────────────────────────────
  console.log('[Luna] ytmView URL yükleniyor:', YOUTUBE_MUSIC_URL)
  ytmView.webContents.loadURL(YOUTUBE_MUSIC_URL)

  // ── YTM WebContents ek olayları ───────────────────────────────────────────

  ytmView.webContents.on('did-start-loading', () => {
    console.log('[Luna] ytmView did-start-loading')
  })

  ytmView.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error(`[Luna] ytmView did-fail-load — kod: ${code}, ${desc}, url: ${url}`)
  })

  ytmView.webContents.on('render-process-gone', (_e, details) => {
    console.error('[Luna] ytmView render process gone:', details.reason)
  })

  ytmView.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const { hostname } = new URL(url)
      const isAllowed = ALLOWED_DOMAINS.some((d) => hostname.includes(d))
      if (!isAllowed) {
        shell.openExternal(url)
        return { action: 'deny' }
      }
    } catch {
      return { action: 'deny' }
    }
    return { action: 'deny' }
  })

  // ── Pencere hazır: göster, tray kur, thumbar kur, mini player kısayolu ──
  mainWindow.once('ready-to-show', () => {
    console.log('[Luna] mainWindow ready-to-show')
    mainWindow?.show()
    updateViewBounds()
    setupThumbar(mainWindow!, ytmView!)

    initTray(mainWindow!, (action, value) => {
      if (ytmView && !ytmView.webContents.isDestroyed()) {
        ytmView.webContents.send('player:command', { action, value })
      }
    })

    registerMiniPlayerShortcut(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        toggleMiniPlayer(mainWindow)
      }
    })
    console.log('[Luna] Ctrl+M mini player kısayolu register edildi')

    // ── Auto-updater başlat (sadece production'da) ────────────────────────
    initAutoUpdater(mainWindow!)
  })

  // ── Resize olaylarında BrowserView sınırlarını güncelle ──────────────────
  mainWindow.on('resize', updateViewBounds)
  mainWindow.on('maximize', () => {
    updateViewBounds()
    setImmediate(updateViewBounds)
  })
  mainWindow.on('unmaximize', () => {
    updateViewBounds()
    setImmediate(updateViewBounds)
  })
  mainWindow.on('enter-full-screen', updateViewBounds)
  mainWindow.on('leave-full-screen', updateViewBounds)
  mainWindow.on('restore', updateViewBounds)

  // ── Save window bounds before close/hide ──────────────────────────────────
  const saveWindowBounds = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const isMax = mainWindow.isMaximized()
    const bounds = isMax ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    setSetting('window', {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized: isMax,
    })
  }

  // ── Close-to-Tray ─────────────────────────────────────────────────────────
  mainWindow.on('close', (e) => {
    saveWindowBounds()
    if (!isQuitting) {
      e.preventDefault()
      mainWindow?.hide()
      console.log('[Luna] Pencere gizlendi — tray\'de çalmaya devam ediliyor')
    }
  })

  // ── Gerçek kapanma: temizlik ──────────────────────────────────────────────
  mainWindow.on('closed', () => {
    console.log('[Luna] mainWindow closed — temizleniyor')
    unregisterIpcHandlers()
    unregisterMediaKeys()
    unregisterMiniPlayerShortcut()
    destroyTray()
    destroyMiniPlayer()
    ytmService = null
    ytmView = null
    mainWindow = null
  })

  console.log('[Luna] createWindow() tamamlandı')
}

// ─── App Lifecycle ────────────────────────────────────────────────────────────

const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  console.log('[Luna] Başka bir instance zaten çalışıyor — bu instance kapatılıyor')
  app.quit()
} else {
  app.on('second-instance', () => {
    console.log('[Luna] İkinci instance denendi — mevcut pencere öne getiriliyor')
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

app.whenReady().then(() => {
  console.log('[Luna] app.whenReady() — uygulama hazır')

  // Initialize settings store (better-sqlite3)
  initStore()
  console.log('[Luna] Settings store initialized')

  ipcMain.on('luna:log', (_event, msg: string) => {
    console.log('[YTM Preload]', msg)
  })

  app.on('before-quit', () => {
    console.log('[Luna] before-quit — isQuitting = true')
    isQuitting = true
  })

  app.setLoginItemSettings({
    openAtLogin: false,
    openAsHidden: true,
  })

  console.log('[Luna] Session kurulumu tamamlandı — pencere oluşturuluyor')
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    } else if (mainWindow) {
      mainWindow.show()
      mainWindow.focus()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  console.log('[Luna] will-quit — medya tuşları + mini player + tray + store temizleniyor')
  unregisterMediaKeys()
  unregisterMiniPlayerShortcut()
  destroyMiniPlayer()
  destroyTray()
  closeStore()
})

export { mainWindow, ytmView }
