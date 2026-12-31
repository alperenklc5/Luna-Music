import { BrowserWindow, BrowserView, shell } from 'electron'

// ─── Login Window ─────────────────────────────────────────────────────────────
// Opens a standalone BrowserWindow for Google OAuth login.
// Both ytmView and the login window share the DEFAULT session —
// cookies are automatically shared between them.
//
// Google's embedded browser detection is bypassed by:
//   1. Using a current Chrome User-Agent (131+)
//   2. Intercepting Sec-CH-UA-* client hints to match real Chrome
//   3. Falling back to system browser if still blocked

const LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com'
const YOUTUBE_MUSIC_URL = 'https://music.youtube.com'

// Chrome 131 on Windows 11 — must stay up to date
const CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

// Sec-CH-UA header values matching Chrome 131
const SEC_CH_UA = '"Chromium";v="131", "Google Chrome";v="131", "Not_A Brand";v="24"'
const SEC_CH_UA_FULL_VERSION_LIST = '"Chromium";v="131.0.6778.86", "Google Chrome";v="131.0.6778.86", "Not_A Brand";v="24.0.0.0"'
const SEC_CH_UA_PLATFORM = '"Windows"'

let loginWindow: BrowserWindow | null = null

export function openLoginWindow(mainWindow: BrowserWindow, ytmView: BrowserView): void {
  // Already open — just bring it to focus
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus()
    return
  }

  loginWindow = new BrowserWindow({
    width: 500,
    height: 700,
    minWidth: 400,
    minHeight: 500,
    parent: mainWindow,
    modal: false,
    show: false,
    backgroundColor: '#ffffff',
    title: 'Sign in to YouTube Music',
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // No partition → uses defaultSession, same as ytmView
    },
  })

  // ── Intercept request headers to match real Chrome client hints ──────────
  loginWindow.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.google.com/*', '*://*.youtube.com/*', '*://*.googleapis.com/*'] },
    (details, callback) => {
      const headers = { ...details.requestHeaders }

      // Set correct Chrome client hints
      headers['Sec-CH-UA'] = SEC_CH_UA
      headers['Sec-CH-UA-Full-Version-List'] = SEC_CH_UA_FULL_VERSION_LIST
      headers['Sec-CH-UA-Platform'] = SEC_CH_UA_PLATFORM
      headers['Sec-CH-UA-Mobile'] = '?0'
      headers['Sec-CH-UA-Platform-Version'] = '"15.0.0"'
      headers['Sec-CH-UA-Arch'] = '"x86"'
      headers['Sec-CH-UA-Bitness'] = '"64"'
      headers['Sec-CH-UA-Model'] = '""'
      headers['Sec-CH-UA-WoW64'] = '?0'

      // Ensure User-Agent is correct
      headers['User-Agent'] = CHROME_USER_AGENT

      callback({ requestHeaders: headers })
    }
  )

  // Guard against firing multiple times (redirect chain may hit YTM URL mid-flow)
  let loginDetected = false

  loginWindow.webContents.on('did-navigate', (_event, url) => {
    console.log('[Luna] Login window navigated:', url)
    if (loginDetected) return

    // Google may redirect to youtube.com OR music.youtube.com after login
    const isYouTube = url.includes('youtube.com') && !url.includes('accounts.google.com')
    if (isYouTube) {
      loginDetected = true
      console.log('[Luna] Login detected — closing window, reloading ytmView')

      if (loginWindow && !loginWindow.isDestroyed()) {
        loginWindow.close()
      }

      // Always load music.youtube.com regardless of where Google redirected
      if (!ytmView.webContents.isDestroyed()) {
        ytmView.webContents.loadURL(YOUTUBE_MUSIC_URL)
      }

      // Delay the login-complete event to let ytmView load
      setTimeout(() => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('auth:login-complete')
        }
      }, 3000)
    }
  })

  loginWindow.once('ready-to-show', () => {
    loginWindow?.show()
    console.log('[Luna] Login window shown')
  })

  loginWindow.on('closed', () => {
    console.log('[Luna] Login window closed')
    loginWindow = null
  })

  // Pass userAgent directly in loadURL
  loginWindow.loadURL(LOGIN_URL, { userAgent: CHROME_USER_AGENT })
  console.log('[Luna] Login window loading:', LOGIN_URL)
}

// ── External browser fallback ─────────────────────────────────────────────────
// Opens Google sign-in in the user's default system browser.
// After login, user clicks "I've signed in" in Luna which reloads ytmView.

export function openLoginExternal(): void {
  console.log('[Luna] Opening login in system browser')
  shell.openExternal('https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com')
}

export function isLoginWindowOpen(): boolean {
  return loginWindow !== null && !loginWindow.isDestroyed()
}
