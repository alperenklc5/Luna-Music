import { contextBridge, ipcRenderer } from 'electron'
import type { NowPlaying } from '../shared/types'

// ─── Mini Player Preload ──────────────────────────────────────────────────────
// Yalnızca Mini Player BrowserWindow'u için.
// window.miniAPI — NowPlaying okuma + player komutları + kapat.
//
// contextIsolation: true → window.miniAPI üzerinden erişilir
// nodeIntegration: false → Node.js yoktur

contextBridge.exposeInMainWorld('miniAPI', {
  // ── NowPlaying ────────────────────────────────────────────────────────────

  /** Mevcut çalan şarkıyı talep eder (yükleme anında çağrılır) */
  getNowPlaying(): Promise<NowPlaying | null> {
    return ipcRenderer.invoke('player:get-now-playing')
  },

  /** NowPlaying değişikliklerini dinler; cleanup fonksiyonu döner */
  onNowPlayingChanged(callback: (data: NowPlaying) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, data: NowPlaying): void =>
      callback(data)
    ipcRenderer.on('now-playing:update', handler)
    return () => ipcRenderer.removeListener('now-playing:update', handler)
  },

  // ── Player Kontrolleri ─────────────────────────────────────────────────────
  // Main process → ipc/index.ts → ytmView.webContents.send('player:command')

  player: {
    togglePlay(): void {
      ipcRenderer.send('player:command', { action: 'toggle-play' })
    },
    next(): void {
      ipcRenderer.send('player:command', { action: 'next' })
    },
    previous(): void {
      ipcRenderer.send('player:command', { action: 'previous' })
    },
    seekTo(seconds: number): void {
      ipcRenderer.send('player:command', { action: 'seek', value: seconds })
    },
  },

  // ── Pencere Kontrolü ──────────────────────────────────────────────────────

  /** Mini player'ı kapat ve ana pencereyi geri getir */
  close(): void {
    ipcRenderer.send('mini-player:close')
  },
})

// ─── TypeScript Global ────────────────────────────────────────────────────────
declare global {
  interface Window {
    miniAPI: import('../shared/types').MiniAPI
  }
}
