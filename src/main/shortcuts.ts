import { globalShortcut, BrowserWindow, BrowserView, nativeImage } from 'electron'
import type { NativeImage } from 'electron'
import type { PlayerAction } from '../shared/types'

// ─── Player Komut Gönderici ───────────────────────────────────────────────────

function sendToYTM(view: BrowserView, action: PlayerAction, value?: number): void {
  if (!view.webContents.isDestroyed()) {
    view.webContents.send('player:command', { action, value })
  }
}

// ─── Global Media Key Kısayolları ─────────────────────────────────────────────

/**
 * İşletim sistemi düzeyindeki medya tuşlarını kaydet.
 * globalShortcut.isRegistered() ile doğrulama yapılır.
 * Komutlar doğrudan ytmView'a gönderilir.
 */
export function registerMediaKeys(view: BrowserView): void {
  const shortcuts: Array<{ key: string; action: PlayerAction; label: string }> = [
    { key: 'MediaPlayPause',     action: 'toggle-play', label: 'MediaPlayPause'     },
    { key: 'MediaNextTrack',     action: 'next',        label: 'MediaNextTrack'     },
    { key: 'MediaPreviousTrack', action: 'previous',    label: 'MediaPreviousTrack' },
    { key: 'MediaStop',          action: 'pause',       label: 'MediaStop'          },
  ]

  let successCount = 0

  for (const { key, action, label } of shortcuts) {
    try {
      if (globalShortcut.isRegistered(key)) {
        console.warn(`[Luna] ${label} zaten register — önce unregister ediliyor`)
        globalShortcut.unregister(key)
      }

      globalShortcut.register(key, () => {
        console.log(`[Luna] Media key tetiklendi: ${label} → ${action}`)
        sendToYTM(view, action)
      })

      const verified = globalShortcut.isRegistered(key)
      if (verified) {
        console.log(`[Luna] ✓ ${label} register başarılı`)
        successCount++
      } else {
        console.error(`[Luna] ✗ ${label} register BAŞARISIZ — başka uygulama kullanıyor olabilir`)
      }
    } catch (err) {
      console.error(`[Luna] ✗ ${label} register exception:`, err)
    }
  }

  console.log(`[Luna] Media key özeti: ${successCount}/${shortcuts.length} tuş register edildi`)
}

/**
 * Yalnızca media key'leri unregister eder.
 * unregisterAll() KULLANILMAZ — Ctrl+M (mini player) bağımsız yönetilir.
 */
export function unregisterMediaKeys(): void {
  globalShortcut.unregister('MediaPlayPause')
  globalShortcut.unregister('MediaNextTrack')
  globalShortcut.unregister('MediaPreviousTrack')
  globalShortcut.unregister('MediaStop')
  console.log('[Luna] Media key\'ler unregister edildi')
}

// ─── Mini Player Kısayolu (Ctrl+M) ───────────────────────────────────────────

/**
 * Ctrl+M kısayolunu kaydet.
 * Mini player toggle callback'i bağlar.
 * registerMediaKeys'ten ayrı yönetilir — unregisterMediaKeys bunu etkilemez.
 */
export function registerMiniPlayerShortcut(toggleCb: () => void): void {
  const key = 'CommandOrControl+M'

  try {
    if (globalShortcut.isRegistered(key)) {
      console.warn(`[Luna] ${key} zaten register — unregister ediliyor`)
      globalShortcut.unregister(key)
    }

    globalShortcut.register(key, () => {
      console.log('[Luna] Ctrl+M tetiklendi — mini player toggle')
      toggleCb()
    })

    const verified = globalShortcut.isRegistered(key)
    console.log(
      `[Luna] ${verified ? '✓' : '✗'} Ctrl+M mini player kısayolu ${verified ? 'register edildi' : 'BAŞARISIZ'}`,
    )
  } catch (err) {
    console.error('[Luna] Ctrl+M register exception:', err)
  }
}

export function unregisterMiniPlayerShortcut(): void {
  globalShortcut.unregister('CommandOrControl+M')
  console.log('[Luna] Ctrl+M kısayolu unregister edildi')
}

// ─── Thumbar Icon Üretici ─────────────────────────────────────────────────────
// nativeImage.createFromBuffer ile saf RGBA'dan 32×32 ikon üretir.

const SZ = 32

function icon(draw: (buf: Uint8ClampedArray) => void): NativeImage {
  const buf = new Uint8ClampedArray(SZ * SZ * 4)
  draw(buf)
  return nativeImage.createFromBuffer(Buffer.from(buf.buffer), { width: SZ, height: SZ })
}

function px(buf: Uint8ClampedArray, x: number, y: number, a = 255): void {
  if (x < 0 || x >= SZ || y < 0 || y >= SZ) return
  const i = (y * SZ + x) * 4
  buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 255; buf[i + 3] = a
}

function playIcon(): NativeImage {
  return icon((b) => {
    for (let y = 7; y <= 25; y++) {
      const t = (y - 7) / (25 - 7)
      const right = 10 + Math.round(13 * (1 - Math.abs(t - 0.5) * 2))
      for (let x = 10; x <= right; x++) px(b, x, y)
    }
  })
}

function pauseIcon(): NativeImage {
  return icon((b) => {
    for (let y = 8; y <= 24; y++) {
      for (let x = 9; x <= 13; x++) px(b, x, y)
      for (let x = 19; x <= 23; x++) px(b, x, y)
    }
  })
}

function nextIcon(): NativeImage {
  return icon((b) => {
    for (let y = 8; y <= 24; y++) {
      const t = (y - 8) / (24 - 8)
      const right = 8 + Math.round(12 * (1 - Math.abs(t - 0.5) * 2))
      for (let x = 8; x <= right; x++) px(b, x, y)
      for (let x = 22; x <= 25; x++) px(b, x, y)
    }
  })
}

function prevIcon(): NativeImage {
  return icon((b) => {
    for (let y = 8; y <= 24; y++) {
      const t = (y - 8) / (24 - 8)
      const left = 24 - Math.round(12 * (1 - Math.abs(t - 0.5) * 2))
      for (let x = left; x <= 24; x++) px(b, x, y)
      for (let x = 7; x <= 10; x++) px(b, x, y)
    }
  })
}

// ─── Windows Thumbar ──────────────────────────────────────────────────────────

let cachedIcons: {
  play: NativeImage
  pause: NativeImage
  next: NativeImage
  prev: NativeImage
} | null = null

function getIcons() {
  if (!cachedIcons) {
    cachedIcons = {
      play: playIcon(),
      pause: pauseIcon(),
      next: nextIcon(),
      prev: prevIcon(),
    }
  }
  return cachedIcons
}

function buildThumbar(
  win: BrowserWindow,
  view: BrowserView,
  isPlaying: boolean,
): Parameters<BrowserWindow['setThumbarButtons']>[0] {
  const ic = getIcons()
  return [
    {
      tooltip: 'Önceki',
      icon: ic.prev,
      click: () => sendToYTM(view, 'previous'),
    },
    {
      tooltip: isPlaying ? 'Duraklat' : 'Oynat',
      icon: isPlaying ? ic.pause : ic.play,
      click: () => sendToYTM(view, 'toggle-play'),
      flags: ['enabled'],
    },
    {
      tooltip: 'Sonraki',
      icon: ic.next,
      click: () => sendToYTM(view, 'next'),
    },
  ]
}

export function setupThumbar(win: BrowserWindow, view: BrowserView): void {
  if (process.platform !== 'win32') return
  win.setThumbarButtons(buildThumbar(win, view, false))
  console.log('[Luna] Windows thumbar kuruldu')
}

export function updateThumbar(
  win: BrowserWindow,
  view: BrowserView,
  isPlaying: boolean,
): void {
  if (process.platform !== 'win32') return
  if (win.isDestroyed()) return
  win.setThumbarButtons(buildThumbar(win, view, isPlaying))
}
