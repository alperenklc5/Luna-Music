import { ipcMain, BrowserWindow, BrowserView, session } from 'electron'
import { openLoginExternal } from '../loginWindow'
import type { NowPlaying, PlayerCommand, QueueTrack, PlaylistItem, HomeFeedSection, LyricsLine, UserInfo, YtmNavigateParams, EQBands, LoudnessNormMode } from '../../shared/types'
import { handleInnerTubeResponse } from '../innertube'
import type { YouTubeMusicService } from '../services/YouTubeMusicService'
import { lyricsToLines } from '../services/YouTubeMusicService'
import {
  getAllSettings,
  getSetting,
  setSetting,
  resetSettings,
  getEQPresets,
  saveEQPreset,
  deleteEQPreset,
} from '../store'

// ─── State ────────────────────────────────────────────────────────────────────

let currentNowPlaying: NowPlaying | null = null
let currentQueue: QueueTrack[] = []
let currentPlaylists: PlaylistItem[] = []
let currentHomeFeed: HomeFeedSection[] = []
let currentLyrics: LyricsLine[] = []
let currentUserInfo: UserInfo = { name: '', avatar: '', isSignedIn: false }

// Track the last videoId we enriched via getTrackInfo so we don't refetch on
// every progress tick — only when the actual track changes.
let lastEnrichedVideoId: string | null = null

// User-set volume: When the user changes volume via our UI, we store the
// desired value here. This takes precedence over any volume reported by
// YTM's video element (which may reset to its own slider value).
// We also periodically re-apply this to the video element to fight YTM resets.
let userDesiredVolume: number | null = null
let volumeEnforceTimer: ReturnType<typeof setInterval> | null = null
const winEventCleanups: Array<() => void> = []

// Callback'ler — main.ts tarafından bağlanır
let thumbarCb: ((isPlaying: boolean) => void) | null = null
let trayUpdateCb: ((np: NowPlaying) => void) | null = null
let notificationCb: ((np: NowPlaying) => void) | null = null
let miniPlayerToggleCb: (() => void) | null = null
let miniPlayerCloseCb: (() => void) | null = null
let loginOpenCb: (() => void) | null = null

// ─── Getter / Setter'lar ──────────────────────────────────────────────────────

export function getCurrentNowPlaying(): NowPlaying | null {
  return currentNowPlaying
}

export function setThumbarUpdateCallback(cb: (isPlaying: boolean) => void): void {
  thumbarCb = cb
}

export function setTrayUpdateCallback(cb: (np: NowPlaying) => void): void {
  trayUpdateCb = cb
}

export function setNotificationCallback(cb: (np: NowPlaying) => void): void {
  notificationCb = cb
}

export function setMiniPlayerToggleCallback(cb: () => void): void {
  miniPlayerToggleCb = cb
}

export function setMiniPlayerCloseCallback(cb: () => void): void {
  miniPlayerCloseCb = cb
}

export function setLoginOpenCallback(cb: () => void): void {
  loginOpenCb = cb
}

// ─── Handler Kaydı ────────────────────────────────────────────────────────────

export function registerIpcHandlers(
  win: BrowserWindow,
  view: BrowserView,
  getService: () => YouTubeMusicService | null,
): void {
  unregisterIpcHandlers()

  // ── Window Kontrol Handler'ları ─────────────────────────────────────────────

  ipcMain.on('window:minimize', () => {
    if (!win.isDestroyed()) win.minimize()
  })

  ipcMain.on('window:maximize', () => {
    if (win.isDestroyed()) return
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  })

  ipcMain.on('window:close', () => {
    if (!win.isDestroyed()) win.close()
  })

  ipcMain.on('window:reload', () => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.reload()
    }
  })

  ipcMain.handle('window:is-maximized', () => {
    if (win.isDestroyed()) return false
    return win.isMaximized()
  })

  const onMaximize = (): void => {
    if (!win.isDestroyed()) win.webContents.send('window:maximize-changed', true)
  }
  const onUnmaximize = (): void => {
    if (!win.isDestroyed()) win.webContents.send('window:maximize-changed', false)
  }
  win.on('maximize', onMaximize)
  win.on('unmaximize', onUnmaximize)
  winEventCleanups.push(
    () => { if (!win.isDestroyed()) { win.removeListener('maximize', onMaximize); win.removeListener('unmaximize', onUnmaximize) } }
  )

  // ── Navigation Handler'ları ─────────────────────────────────────────────────

  // SPA-uyumlu navigation helper — YouTube Music'in SPA router'ını kullanır.
  // executeJavaScript ile page context'te anchor click yaparak tam sayfa
  // yenilemesi olmadan navigasyon sağlar → müzik kesilmez.
  function spaNavigate(url: string): void {
    if (view.webContents.isDestroyed()) return
    view.webContents.executeJavaScript(`
      (function() {
        var a = document.createElement('a');
        a.href = ${JSON.stringify(url)};
        a.style.position = 'fixed';
        a.style.top = '-9999px';
        a.style.opacity = '0';
        document.body.appendChild(a);
        a.click();
        a.remove();
      })()
    `).catch((e) => {
      console.error('[Luna] SPA navigate hatası:', e)
    })
  }

  ipcMain.on('navigation:go-back', () => {
    if (view.webContents.isDestroyed()) return
    const history = view.webContents.navigationHistory
    if (!history || typeof history.getActiveIndex !== 'function') {
      // Fallback: navigationHistory yoksa klasik goBack
      if (view.webContents.canGoBack()) view.webContents.goBack()
      return
    }
    const currentIndex = history.getActiveIndex()
    // Watch (Now Playing) sayfalarını atla — önceki browse sayfasına dön
    for (let i = currentIndex - 1; i >= 0; i--) {
      const entry = history.getEntryAtIndex(i)
      if (entry && !entry.url.includes('/watch')) {
        const offset = i - currentIndex
        if (typeof history.goToOffset === 'function') {
          history.goToOffset(offset)
        } else if (typeof (view.webContents as any).goToOffset === 'function') {
          ;(view.webContents as any).goToOffset(offset)
        } else {
          view.webContents.goBack()
        }
        return
      }
    }
    // Hiç browse sayfası yoksa normal goBack
    if (view.webContents.canGoBack()) {
      view.webContents.goBack()
    }
  })

  ipcMain.on('navigation:go-forward', () => {
    if (!view.webContents.isDestroyed() && view.webContents.canGoForward()) {
      view.webContents.goForward()
    }
  })

  ipcMain.on('navigation:search', (_event, query: string) => {
    if (!view.webContents.isDestroyed() && typeof query === 'string' && query.trim()) {
      const url = `https://music.youtube.com/search?q=${encodeURIComponent(query.trim())}`
      spaNavigate(url)
    }
  })

  ipcMain.on('navigation:navigate-to', (_event, url: string) => {
    if (!view.webContents.isDestroyed() && typeof url === 'string' && url.trim()) {
      spaNavigate(url)
    }
  })

  // navigation:play-url — navigate ytmView to URL, then auto-click play button
  ipcMain.on('navigation:play-url', (_event, url: string) => {
    if (view.webContents.isDestroyed() || typeof url !== 'string' || !url.trim()) return

    spaNavigate(url)

    if (url.includes('watch?v=') || url.includes('watch?')) return

    const onLoad = (): void => {
      view.webContents.removeListener('did-finish-load', onLoad)
      setTimeout(() => {
        if (view.webContents.isDestroyed()) return
        view.webContents.executeJavaScript(`
          (() => {
            const selectors = [
              'ytmusic-play-button-renderer #play-button',
              '#top-level-buttons ytmusic-play-button-renderer tp-yt-paper-icon-button',
              'ytmusic-play-button-renderer tp-yt-paper-icon-button',
              'ytmusic-play-button-renderer button',
            ];
            for (const sel of selectors) {
              const btn = document.querySelector(sel);
              if (btn) { btn.click(); return true; }
            }
            return false;
          })()
        `).catch(() => {})
      }, 2500)
    }
    view.webContents.on('did-finish-load', onLoad)
    setTimeout(() => view.webContents.removeListener('did-finish-load', onLoad), 15000)
  })

  // ── ytm:navigate — primary playback bridge (Phase 5.3) ─────────────────────
  // Navigates ytmView to a video / playlist / browse URL derived from the
  // youtubei.js data layer's HomeItem / PlaylistSummary IDs.
  // When params.url is set, load that URL directly (used for search).

  ipcMain.handle('ytm:navigate', async (_event, params: YtmNavigateParams) => {
    if (view.webContents.isDestroyed()) return
    const { videoId, playlistId, browseId, url: directUrl } = params

    let url: string

    if (directUrl) {
      // Direct URL — used for search results page and other pre-built URLs
      url = directUrl
    } else if (videoId && playlistId) {
      url = `https://music.youtube.com/watch?v=${videoId}&list=${playlistId}`
    } else if (videoId) {
      url = `https://music.youtube.com/watch?v=${videoId}`
    } else if (playlistId) {
      // Strip VL prefix if present (e.g. "VLPLxxxx" → "PLxxxx" for ?list= param)
      const listId = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
      url = `https://music.youtube.com/playlist?list=${listId}`
    } else if (browseId) {
      // browseId starting with VL is a playlist
      if (browseId.startsWith('VL')) {
        const listId = browseId.slice(2)
        url = `https://music.youtube.com/playlist?list=${listId}`
      } else {
        url = `https://music.youtube.com/browse/${browseId}`
      }
    } else {
      url = 'https://music.youtube.com'
    }

    console.log('[Luna] ytm:navigate →', url)
    spaNavigate(url)
  })

  // ── InnerTube Response Router ───────────────────────────────────────────────

  ipcMain.on('innertube:response', (_event, payload: { endpoint: string; url: string; data: unknown }) => {
    try {
      handleInnerTubeResponse(payload.endpoint, payload.url, payload.data)
    } catch (e) {
      console.error('[InnerTube] Unhandled error in response handler:', e)
    }
  })

  // ── Play Item (click card directly in YTM DOM) ─────────────────────────────

  ipcMain.on('play-item', (_event, data: { title: string; url: string }) => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('play-item', data)
    }
  })

  // ── Now Playing Handler'ları (YTM Preload → Main) ───────────────────────────

  // Track last broadcast time to throttle secondary window updates
  let _lastSecondaryBroadcast = 0

  ipcMain.on('now-playing:changed', (_event, nowPlayingRaw: NowPlaying) => {
    // ── Merge enriched artist / albumArt so tick overrides don't clobber them ──
    // The DOM observer's artist byline selector is unreliable — it returns '' most
    // of the time.  getTrackInfo() fills in the real artist once per videoId change.
    // Without this merge, every 1-second tick would reset artist back to ''.
    let nowPlaying = nowPlayingRaw
    if (nowPlayingRaw.videoId && currentNowPlaying?.videoId === nowPlayingRaw.videoId) {
      // Merge enriched fields so unreliable DOM selectors don't clobber previously
      // extracted values on subsequent ticks for the same track.
      nowPlaying = {
        ...nowPlayingRaw,
        // artist: DOM byline is unreliable — keep enriched value when raw misses
        artist: nowPlayingRaw.artist || currentNowPlaying.artist,
        albumArt: nowPlayingRaw.albumArt || currentNowPlaying.albumArt,
        // Browse IDs: byline <a> hrefs are also unreliable — persist once extracted
        artistId: nowPlayingRaw.artistId || currentNowPlaying.artistId,
        albumBrowseId: nowPlayingRaw.albumBrowseId || currentNowPlaying.albumBrowseId,
        // Volume: prefer user-set volume over anything YTM reports.
        // YTM resets video.volume to its own slider value, so we must
        // always override with the user's desired volume.
        volume: userDesiredVolume ?? currentNowPlaying.volume,
      }
    }

    currentNowPlaying = nowPlaying

    // Always send to main window (primary renderer)
    if (!win.isDestroyed()) {
      win.webContents.send('now-playing:update', nowPlaying)
    }

    // Throttle broadcasts to secondary windows (mini player etc) — max 2/sec
    const now = Date.now()
    if (now - _lastSecondaryBroadcast > 500) {
      _lastSecondaryBroadcast = now
      BrowserWindow.getAllWindows().forEach((w) => {
        if (!w.isDestroyed() && w !== win) {
          w.webContents.send('now-playing:update', nowPlaying)
        }
      })
    }

    if (thumbarCb) thumbarCb(nowPlaying.isPlaying)
    if (trayUpdateCb) trayUpdateCb(nowPlaying)
    if (notificationCb) notificationCb(nowPlaying)

    // ── Artist enrichment via getTrackInfo ────────────────────────────────────
    // The DOM observer's artist selector is unreliable when ytmView is off-screen.
    // When the videoId changes, fetch clean metadata from youtubei.js and push it
    // to the renderer as `innertube:player-details` — App.tsx already merges this.
    // We also write the enriched data back into currentNowPlaying so the merge above
    // works on every subsequent tick without re-fetching.
    const videoId = nowPlaying.videoId
    if (videoId && videoId !== lastEnrichedVideoId) {
      lastEnrichedVideoId = videoId
      const svc = getService()
      if (svc && svc.isReady) {
        svc.getTrackInfo(videoId)
          .then((info) => {
            if (!info) return
            console.log(`[IPC] getTrackInfo("${videoId}") → artist="${info.artist}", artistId="${info.artistId}", albumBrowseId="${info.albumBrowseId}"`)
            // Persist enriched fields into currentNowPlaying so future ticks get them merged
            if (currentNowPlaying?.videoId === info.videoId) {
              currentNowPlaying = {
                ...currentNowPlaying,
                artist: info.artist || currentNowPlaying.artist,
                albumArt: info.albumArt || currentNowPlaying.albumArt,
                artistId: info.artistId || currentNowPlaying.artistId,
                albumBrowseId: info.albumBrowseId || currentNowPlaying.albumBrowseId,
              }
            }
            if (!win.isDestroyed()) {
              win.webContents.send('innertube:player-details', info)
            }
          })
          .catch((e) => {
            console.warn(`[IPC] getTrackInfo("${videoId}") failed:`, e)
          })
      }
    }
  })

  ipcMain.on('playback:state-changed', (_event, isPlaying: boolean) => {
    if (currentNowPlaying) {
      currentNowPlaying = { ...currentNowPlaying, isPlaying }
    }

    if (!win.isDestroyed()) {
      win.webContents.send('playback:update', isPlaying)
    }

    if (thumbarCb) thumbarCb(isPlaying)
  })

  ipcMain.on('volume:changed', (_event, volume: number) => {
    // If a user-desired volume is set, ignore YTM's volumechange events
    // (YTM often resets to its own slider value). Only accept if it matches
    // what the user wanted (confirming the set took effect).
    if (userDesiredVolume !== null && Math.abs(volume - userDesiredVolume) > 2) {
      // YTM tried to reset — re-apply the user's desired volume
      if (!view.webContents.isDestroyed()) {
        view.webContents.send('player:command', { action: 'set-volume', value: userDesiredVolume })
      }
      return
    }
    if (currentNowPlaying) {
      currentNowPlaying = { ...currentNowPlaying, volume }
    }
  })

  // ── Player Command Handler ──────────────────────────────────────────────────

  ipcMain.on('player:command', (_event, cmd: PlayerCommand) => {
    // Track user-initiated volume changes
    if (cmd.action === 'set-volume' && typeof cmd.value === 'number') {
      userDesiredVolume = cmd.value
      if (currentNowPlaying) {
        currentNowPlaying = { ...currentNowPlaying, volume: cmd.value }
      }

      // Set up a short-lived enforcement timer: re-apply volume every 200ms
      // for 2 seconds to fight YTM's resets.
      if (volumeEnforceTimer) clearInterval(volumeEnforceTimer)
      let enforceCount = 0
      volumeEnforceTimer = setInterval(() => {
        enforceCount++
        if (enforceCount > 10 || view.webContents.isDestroyed()) {
          if (volumeEnforceTimer) clearInterval(volumeEnforceTimer)
          volumeEnforceTimer = null
          return
        }
        view.webContents.send('player:command', { action: 'set-volume', value: userDesiredVolume })
      }, 200)
    }

    // Seek commands are handled via executeJavaScript in the PAGE context
    // instead of preload. This bypasses contextIsolation limitations and
    // ensures we find the correct (currently playing) video element — YTM
    // can have multiple <video> elements after auto-advance.
    if (cmd.action === 'seek' && typeof cmd.value === 'number' && !view.webContents.isDestroyed()) {
      const seekSeconds = cmd.value
      view.webContents.executeJavaScript(`
        (function() {
          var video = document.querySelector('video');
          if (!video) return false;

          // YTM concatenates songs in a single MediaSource stream.
          // video.currentTime is ABSOLUTE within the stream, but the user
          // seeks relative to the CURRENT song. We must calculate the offset.
          //
          // YTM's progress bar shows song-relative time:
          //   slider.value     = current position within this song
          //   aria-valuemax    = this song's duration
          //
          // offset = video.currentTime - slider.value
          // actual seek target = offset + userRequestedSeconds

          var slider = document.querySelector('ytmusic-player-bar #progress-bar');
          var songRelativeTime = NaN;
          var songDuration = NaN;

          if (slider) {
            // In page context we can access Polymer element properties
            songRelativeTime = parseFloat(slider.value);
            if (isNaN(songRelativeTime)) {
              songRelativeTime = parseFloat(slider.getAttribute('value') || '');
            }
            songDuration = parseFloat(slider.getAttribute('aria-valuemax') || '');
          }

          var targetSeconds = ${seekSeconds};

          if (!isNaN(songRelativeTime) && !isNaN(songDuration) && songDuration > 0) {
            // Clamp target to song duration
            targetSeconds = Math.max(0, Math.min(targetSeconds, songDuration));
            // Calculate stream offset (where current song starts in the stream)
            var streamOffset = video.currentTime - songRelativeTime;
            // Absolute position in stream
            var absoluteTarget = streamOffset + targetSeconds;
            video.currentTime = absoluteTarget;
          } else {
            // Fallback — direct seek (works for first song)
            video.currentTime = targetSeconds;
          }
          return true;
        })();
      `).catch(() => {})
      view.webContents.send('player:command', { action: 'seek-done' } as any)
      return
    }

    if (!view.webContents.isDestroyed()) {
      view.webContents.send('player:command', cmd)
    }
  })

  ipcMain.handle('player:get-now-playing', () => {
    return currentNowPlaying
  })

  ipcMain.handle('player:get-volume', () => {
    return currentNowPlaying?.volume ?? 100
  })

  // ── Queue Handler'ları ──────────────────────────────────────────────────────

  ipcMain.on('queue:changed', (_event, queue: QueueTrack[]) => {
    const playing = queue.find((t: QueueTrack) => t.isPlaying)
    console.log(`[IPC] queue:changed received — ${queue.length} tracks, playing="${playing?.title ?? 'NONE'}" / "${playing?.artist ?? ''}"`)
    currentQueue = queue
    if (!win.isDestroyed()) {
      win.webContents.send('queue:update', queue)
      console.log(`[IPC] queue:update sent to renderer`)
    }
  })

  ipcMain.handle('queue:get', () => {
    const playing = currentQueue.find((t: QueueTrack) => t.isPlaying)
    console.log(`[IPC] queue:get invoked — returning ${currentQueue.length} tracks, playing="${playing?.title ?? 'NONE'}"`)
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('queue:request')
    }
    return currentQueue
  })

  ipcMain.on('queue:skip-to', (_event, index: number, title?: string, artist?: string) => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('queue:skip-to', index, title ?? '', artist ?? '')
    }
  })

  ipcMain.on('queue:remove', (_event, index: number) => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('queue:remove', index)
    }
  })

  ipcMain.on('queue:move', (_event, fromIndex: number, toIndex: number) => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('queue:move', fromIndex, toIndex)
    }
  })

  // ── Playlists Handler'ları (DOM fallback) ───────────────────────────────────

  ipcMain.on('playlists:changed', (_event, playlists: PlaylistItem[]) => {
    currentPlaylists = playlists
    if (!win.isDestroyed()) {
      win.webContents.send('playlists:update', playlists)
    }
  })

  ipcMain.handle('playlists:get', () => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('playlists:request')
    }
    return currentPlaylists
  })

  // ── Home Feed Handler'ları (DOM fallback) ───────────────────────────────────

  ipcMain.on('home-feed:changed', (_event, sections: HomeFeedSection[]) => {
    currentHomeFeed = sections
    if (!win.isDestroyed()) {
      win.webContents.send('home-feed:update', sections)
    }
  })

  ipcMain.handle('home-feed:get', () => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('home-feed:request')
    }
    return currentHomeFeed
  })

  // ── Lyrics Handler'ları (DOM fallback) ─────────────────────────────────────

  ipcMain.on('lyrics:changed', (_event, lines: LyricsLine[]) => {
    currentLyrics = lines
    if (!win.isDestroyed()) {
      win.webContents.send('lyrics:update', lines)
    }
  })

  ipcMain.handle('lyrics:get', () => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('lyrics:request')
    }
    return currentLyrics
  })

  // ── User Info Handler'ları (DOM fallback) ───────────────────────────────────

  ipcMain.on('user-info:changed', (_event, userInfo: UserInfo) => {
    currentUserInfo = userInfo
    if (!win.isDestroyed()) {
      win.webContents.send('user-info:update', userInfo)
    }
  })

  ipcMain.handle('user-info:get', () => {
    if (!view.webContents.isDestroyed()) {
      view.webContents.send('user-info:request')
    }
    return currentUserInfo
  })

  // ── Auth Handler'ları ────────────────────────────────────────────────────────

  ipcMain.on('auth:open-login', () => {
    console.log('[Luna] auth:open-login — login view açılıyor')
    loginOpenCb?.()
  })

  ipcMain.on('auth:open-login-external', () => {
    console.log('[Luna] auth:open-login-external — sistem tarayıcısında açılıyor')
    openLoginExternal()
  })

  ipcMain.on('auth:refresh', () => {
    console.log('[Luna] auth:refresh — ytmView reload ediliyor')
    if (!view.webContents.isDestroyed()) {
      view.webContents.loadURL('https://music.youtube.com')
    }
    setTimeout(() => {
      if (!view.webContents.isDestroyed()) {
        view.webContents.send('user-info:request')
        view.webContents.send('playlists:request')
        view.webContents.send('home-feed:request')
      }
    }, 4000)
  })

  ipcMain.on('auth:sign-out', async () => {
    console.log('[Luna] auth:sign-out — cookie\'ler temizleniyor')
    try {
      const ses = session.defaultSession
      const allCookies = await ses.cookies.get({})
      const targetCookies = allCookies.filter(
        (c) => c.domain?.includes('youtube.com') || c.domain?.includes('google.com'),
      )
      for (const c of targetCookies) {
        const proto = c.secure ? 'https' : 'http'
        const host = c.domain?.startsWith('.') ? c.domain.slice(1) : (c.domain ?? '')
        await ses.cookies.remove(`${proto}://${host}${c.path}`, c.name)
      }
      console.log(`[Luna] ${targetCookies.length} cookie temizlendi`)
    } catch (e) {
      console.error('[Luna] Cookie temizleme hatası:', e)
    }

    if (!win.isDestroyed()) {
      win.webContents.send('user-info:update', { name: '', avatar: '', isSignedIn: false })
      win.webContents.send('playlists:update', [])
      win.webContents.send('yt-data:user-updated', null)
      win.webContents.send('yt-data:playlists-updated', [])
    }

    if (!view.webContents.isDestroyed()) {
      view.webContents.loadURL('https://music.youtube.com')
    }
  })

  // ── Mini Player Handler'ları ─────────────────────────────────────────────────

  ipcMain.on('mini-player:toggle', () => {
    if (miniPlayerToggleCb) miniPlayerToggleCb()
  })

  ipcMain.on('mini-player:close', () => {
    if (miniPlayerCloseCb) miniPlayerCloseCb()
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // youtubei.js data handlers — Phase 5.3
  // All channels are prefixed yt-data: to distinguish from DOM-scraping channels.
  // ═══════════════════════════════════════════════════════════════════════════

  // ── yt-data:library ─────────────────────────────────────────────────────────
  // Returns all library sections (playlists, artists, albums, etc.) as HomeSection[].
  // Main-process console logs the raw youtubei.js shape for structure discovery.

  ipcMain.handle('yt-data:library', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) return { error: 'not-authenticated' }
    try {
      return await svc.getLibrary()
    } catch (e) {
      console.error('[IPC] yt-data:library error:', e)
      return { error: String(e) }
    }
  })

  // ── yt-data:subscribed-artists ──────────────────────────────────────────────

  ipcMain.handle('yt-data:subscribed-artists', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) return { error: 'not-authenticated' }
    try {
      return await svc.getSubscribedArtists()
    } catch (e) {
      console.error('[IPC] yt-data:subscribed-artists error:', e)
      return { error: String(e) }
    }
  })

  // ── yt-data:home-feed ───────────────────────────────────────────────────────

  ipcMain.handle('yt-data:home-feed', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) {
      console.log('[IPC] yt-data:home-feed — service not ready')
      return { error: 'not-authenticated' }
    }
    try {
      const sections = await svc.getHomeFeed()
      console.log(`[IPC] yt-data:home-feed — returning ${sections.length} sections`)
      return sections
    } catch (e) {
      console.error('[IPC] yt-data:home-feed error:', e)
      return { error: String(e) }
    }
  })

  // ── yt-data:explore-feed ─────────────────────────────────────────────────────

  ipcMain.handle('yt-data:explore-feed', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) {
      console.log('[IPC] yt-data:explore-feed — service not ready')
      return { error: 'not-authenticated' }
    }
    try {
      const sections = await svc.getExploreFeed()
      console.log(`[IPC] yt-data:explore-feed — returning ${sections.length} sections`)
      return sections
    } catch (e) {
      console.error('[IPC] yt-data:explore-feed error:', e)
      return { error: String(e) }
    }
  })

  // ── yt-data:playlists ───────────────────────────────────────────────────────

  ipcMain.handle('yt-data:playlists', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) return { error: 'not-authenticated' }
    try {
      return await svc.getLibraryPlaylists()
    } catch (e) {
      console.error('[IPC] yt-data:playlists error:', e)
      return { error: String(e) }
    }
  })

  // ── yt-data:playlist ────────────────────────────────────────────────────────

  ipcMain.handle('yt-data:playlist', async (_event, id: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return null
    try {
      return await svc.getPlaylist(id)
    } catch (e) {
      console.error(`[IPC] yt-data:playlist(${id}) error:`, e)
      return null
    }
  })

  // ── yt-data:lyrics ──────────────────────────────────────────────────────────
  // Returns LyricsLine[] (not Lyrics) so existing React components work as-is.

  ipcMain.handle('yt-data:lyrics', async (_event, videoId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) {
      console.warn(`[IPC] yt-data:lyrics(${videoId}) — service not ready`)
      return []
    }
    if (!videoId || typeof videoId !== 'string') {
      console.warn(`[IPC] yt-data:lyrics — invalid videoId: ${videoId}`)
      return []
    }
    try {
      // Pass track info for LRCLIB synced lyrics lookup.
      // CRITICAL: title/artist may not be populated yet when lyrics are
      // requested immediately after a track change. The enrichment pipeline
      // (getTrackInfo) runs asynchronously. If title/artist are empty,
      // wait briefly for enrichment to complete so LRCLIB can be tried.
      let np = currentNowPlaying
      if (np?.videoId === videoId && (!np?.title || !np?.artist)) {
        console.log(`[IPC] yt-data:lyrics("${videoId}") — title/artist empty, waiting for enrichment (max 3s)...`)
        for (let i = 0; i < 15; i++) {
          await new Promise(r => setTimeout(r, 200))
          np = currentNowPlaying
          if (np?.videoId === videoId && np?.title && np?.artist) {
            console.log(`[IPC] yt-data:lyrics("${videoId}") — enrichment arrived after ${(i + 1) * 200}ms: "${np.title}" / "${np.artist}"`)
            break
          }
        }
      }
      console.log(`[IPC] yt-data:lyrics("${videoId}") — title="${np?.title}", artist="${np?.artist}", duration=${np?.duration}`)
      const startTime = Date.now()
      const lyrics = await svc.getLyrics(
        videoId,
        np?.title,
        np?.artist,
        np?.duration,
      )
      const elapsed = Date.now() - startTime
      const lines = lyricsToLines(lyrics)
      const hasSynced = lines.some(l => l.startTimeMs !== undefined && l.startTimeMs > 0)
      console.log(`[IPC] yt-data:lyrics("${videoId}") — ${elapsed}ms, ${lines.length} lines, synced=${hasSynced}, source=${lyrics?.synced ? 'timed' : 'plain'}`)

      // Debug: log first/last timestamps for synced lyrics
      if (hasSynced && lines.length > 0) {
        const firstTs = lines.find(l => l.startTimeMs !== undefined)
        const lastTs = [...lines].reverse().find(l => l.startTimeMs !== undefined)
        console.log(`[IPC] yt-data:lyrics("${videoId}") — timestamps: first=${firstTs?.startTimeMs}ms, last=${lastTs?.startTimeMs}ms, text0="${firstTs?.text?.substring(0, 30)}"`)
      }

      return lines
    } catch (e) {
      console.error(`[IPC] yt-data:lyrics(${videoId}) error:`, e)
      return []
    }
  })

  // ── yt-data:search ──────────────────────────────────────────────────────────

  ipcMain.handle('yt-data:search', async (_event, query: string, filter?: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return { error: 'not-authenticated' }
    if (!query || typeof query !== 'string') return { error: 'invalid-query' }
    try {
      return await svc.search(query, filter)
    } catch (e) {
      console.error(`[IPC] yt-data:search("${query}") error:`, e)
      return { error: String(e) }
    }
  })

  // ── yt-data:user ────────────────────────────────────────────────────────────

  ipcMain.handle('yt-data:user', async () => {
    const svc = getService()
    if (!svc || !svc.isReady) return null
    try {
      return await svc.getCurrentUser()
    } catch (e) {
      console.error('[IPC] yt-data:user error:', e)
      return null
    }
  })

  // ── yt-data:up-next ─────────────────────────────────────────────────────────

  ipcMain.handle('yt-data:up-next', async (_event, videoId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return []
    if (!videoId) return []
    try {
      return await svc.getUpNext(videoId)
    } catch (e) {
      console.error(`[IPC] yt-data:up-next(${videoId}) error:`, e)
      return []
    }
  })

  // ── yt-data:browse-detail ───────────────────────────────────────────────────
  // Fetches album or playlist detail for a home-feed card's browseId.
  // Routes internally: MPRE/OLAK → getAlbum, VL/PL → getPlaylist.

  ipcMain.handle('yt-data:browse-detail', async (_event, browseId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return null
    if (!browseId || typeof browseId !== 'string') return null
    try {
      console.log(`[IPC] yt-data:browse-detail("${browseId}")`)
      return await svc.getBrowseDetail(browseId)
    } catch (e) {
      console.error(`[IPC] yt-data:browse-detail("${browseId}") error:`, e)
      return null
    }
  })

  // ── yt-data:album ───────────────────────────────────────────────────────────
  // Dedicated album fetch by browseId (MPRE / MPREb_ / OLAK prefix).
  // Returns BrowseDetail with type 'album' and parsed track list.

  ipcMain.handle('yt-data:album', async (_event, browseId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return null
    if (!browseId || typeof browseId !== 'string') return null
    try {
      console.log(`[IPC] yt-data:album("${browseId}")`)
      return await svc.getAlbum(browseId)
    } catch (e) {
      console.error(`[IPC] yt-data:album("${browseId}") error:`, e)
      return null
    }
  })

  // ── yt-data:artist ──────────────────────────────────────────────────────────
  // Fetches full artist page by browseId (UC prefix).

  ipcMain.handle('yt-data:artist', async (_event, artistId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady) return null
    if (!artistId || typeof artistId !== 'string') return null
    try {
      console.log(`[IPC] yt-data:artist("${artistId}")`)
      return await svc.getArtist(artistId)
    } catch (e) {
      console.error(`[IPC] yt-data:artist("${artistId}") error:`, e)
      return null
    }
  })

  // ── yt-data:track-info ─────────────────────────────────────────────────────
  // Returns { artistId, albumBrowseId } for a videoId so the renderer can
  // navigate to the correct artist/album page from context menus.

  ipcMain.handle('yt-data:track-info', async (_event, videoId: string) => {
    const svc = getService()
    if (!svc || !svc.isReady || !videoId) return null
    try {
      const info = await svc.getTrackInfo(videoId)
      if (!info) return null
      return { artistId: info.artistId, albumBrowseId: info.albumBrowseId }
    } catch (e) {
      console.error(`[IPC] yt-data:track-info(${videoId}) error:`, e)
      return null
    }
  })

  // ── yt-data:add-to-playlist ─────────────────────────────────────────────────
  // Uses ytmView's own authenticated session to call the InnerTube API directly.
  // This guarantees proper SAPISIDHASH, cookies, and X-Goog-PageId headers.

  ipcMain.handle('yt-data:add-to-playlist', async (_event, videoId: string, playlistId: string) => {
    console.log(`[IPC] yt-data:add-to-playlist — videoId=${videoId} playlistId=${playlistId}`)
    if (!videoId || !playlistId) { console.error('[IPC] add-to-playlist: missing args'); return false }
    // Strip VL prefix — InnerTube playlist edit expects raw PLxxxx
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    try {
      const result = await view.webContents.executeJavaScript(`
        (async () => {
          try {
            // Extract auth data from YouTube Music's page config
            const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
            const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
            const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

            // Generate SAPISIDHASH from cookies
            function getCookie(name) {
              const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
              return m ? decodeURIComponent(m[1]) : '';
            }
            async function generateSAPISIDHASH(origin) {
              const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
              if (!sapisid) return '';
              const ts = Math.floor(Date.now() / 1000);
              const str = ts + ' ' + sapisid + ' ' + origin;
              const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
              const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
              return 'SAPISIDHASH ' + ts + '_' + hash;
            }

            const origin = 'https://music.youtube.com';
            const auth = await generateSAPISIDHASH(origin);

            const headers = {
              'Content-Type': 'application/json',
              'X-Goog-Authuser': '0',
            };
            if (auth) headers['Authorization'] = auth;
            const pageId = context?.user?.onBehalfOfUser;
            if (pageId) headers['X-Goog-PageId'] = pageId;

            const body = JSON.stringify({
              context: context,
              playlistId: ${JSON.stringify(pid)},
              actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: ${JSON.stringify(videoId)} }]
            });

            const resp = await fetch(
              'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false&key=' + apiKey,
              { method: 'POST', headers, body, credentials: 'include' }
            );
            const data = await resp.json();
            // YouTube returns addToToastAction in actions[] on success even when
            // status is STATUS_FAILED (confusing but documented behavior).
            const hasToastAction = Array.isArray(data.actions) &&
              data.actions.some(a => a.addToToastAction || a.openPopupAction);
            const hasPlaylistEditResults = Array.isArray(data.playlistEditResults);
            return {
              ok: resp.ok,
              status: resp.status,
              hasError: !!data.error,
              statusField: data.status,
              hasToastAction,
              hasPlaylistEditResults,
            };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        })()
      `)
      console.log(`[IPC] add-to-playlist result:`, result)
      // Success if: HTTP 200 + no error field + (has toast action OR has edit results OR status succeeded)
      if (result?.ok && !result?.hasError && (result?.hasToastAction || result?.hasPlaylistEditResults || result?.statusField === 'STATUS_SUCCEEDED')) {
        return true
      }
      console.error('[IPC] add-to-playlist: YouTube returned failure', result)
      return false
    } catch (e) {
      console.error(`[IPC] yt-data:add-to-playlist error:`, e)
      return false
    }
  })

  // ── yt-data:create-playlist ──────────────────────────────────────────────────
  // Creates a new playlist via InnerTube API using ytmView's authenticated session.

  ipcMain.handle('yt-data:create-playlist', async (_event, title: string, videoIds?: string[]) => {
    console.log(`[IPC] yt-data:create-playlist — title="${title}" videoIds=${videoIds?.length ?? 0}`)
    if (!title) { console.error('[IPC] create-playlist: missing title'); return null }
    try {
      const result = await view.webContents.executeJavaScript(`
        (async () => {
          try {
            const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
            const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
            const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

            function getCookie(name) {
              const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
              return m ? decodeURIComponent(m[1]) : '';
            }
            async function generateSAPISIDHASH(origin) {
              const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
              if (!sapisid) return '';
              const ts = Math.floor(Date.now() / 1000);
              const str = ts + ' ' + sapisid + ' ' + origin;
              const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
              const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
              return 'SAPISIDHASH ' + ts + '_' + hash;
            }

            const origin = 'https://music.youtube.com';
            const auth = await generateSAPISIDHASH(origin);

            const headers = {
              'Content-Type': 'application/json',
              'X-Goog-Authuser': '0',
            };
            if (auth) headers['Authorization'] = auth;
            const pageId = context?.user?.onBehalfOfUser;
            if (pageId) headers['X-Goog-PageId'] = pageId;

            const videoIdList = ${JSON.stringify(videoIds ?? [])};
            const body = JSON.stringify({
              context: context,
              title: ${JSON.stringify(title)},
              privacyStatus: 'PRIVATE',
              videoIds: videoIdList.length > 0 ? videoIdList : undefined
            });

            const resp = await fetch(
              'https://music.youtube.com/youtubei/v1/playlist/create?prettyPrint=false&key=' + apiKey,
              { method: 'POST', headers, body, credentials: 'include' }
            );
            const data = await resp.json();
            return {
              ok: resp.ok,
              playlistId: data.playlistId || null,
            };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        })()
      `)
      console.log(`[IPC] create-playlist result:`, result)
      if (result?.ok && result?.playlistId) {
        return result.playlistId as string
      }
      console.error('[IPC] create-playlist: failed', result)
      return null
    } catch (e) {
      console.error(`[IPC] yt-data:create-playlist error:`, e)
      return null
    }
  })

  // ── yt-data:delete-playlist ───────────────────────────────────────────────
  // Deletes a user playlist via InnerTube API.

  ipcMain.handle('yt-data:delete-playlist', async (_event, playlistId: string) => {
    console.log(`[IPC] yt-data:delete-playlist — playlistId=${playlistId}`)
    if (!playlistId) { console.error('[IPC] delete-playlist: missing playlistId'); return false }
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    try {
      const result = await view.webContents.executeJavaScript(`
        (async () => {
          try {
            const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
            const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
            const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

            function getCookie(name) {
              const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
              return m ? decodeURIComponent(m[1]) : '';
            }
            async function generateSAPISIDHASH(origin) {
              const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
              if (!sapisid) return '';
              const ts = Math.floor(Date.now() / 1000);
              const str = ts + ' ' + sapisid + ' ' + origin;
              const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
              const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
              return 'SAPISIDHASH ' + ts + '_' + hash;
            }

            const origin = 'https://music.youtube.com';
            const auth = await generateSAPISIDHASH(origin);

            const headers = {
              'Content-Type': 'application/json',
              'X-Goog-Authuser': '0',
            };
            if (auth) headers['Authorization'] = auth;
            const pageId = context?.user?.onBehalfOfUser;
            if (pageId) headers['X-Goog-PageId'] = pageId;

            const body = JSON.stringify({
              context: context,
              playlistId: ${JSON.stringify(pid)}
            });

            const resp = await fetch(
              'https://music.youtube.com/youtubei/v1/playlist/delete?prettyPrint=false&key=' + apiKey,
              { method: 'POST', headers, body, credentials: 'include' }
            );
            const data = await resp.json();
            return { ok: resp.ok, data };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        })()
      `)
      console.log(`[IPC] delete-playlist result:`, result)
      return !!result?.ok
    } catch (e) {
      console.error(`[IPC] yt-data:delete-playlist error:`, e)
      return false
    }
  })

  // ── yt-data:rename-playlist ─────────────────────────────────────────────────
  // Renames a user playlist via InnerTube editPlaylist endpoint.

  ipcMain.handle('yt-data:rename-playlist', async (_event, playlistId: string, newTitle: string) => {
    console.log(`[IPC] yt-data:rename-playlist — playlistId=${playlistId} newTitle="${newTitle}"`)
    if (!playlistId || !newTitle) { console.error('[IPC] rename-playlist: missing args'); return false }
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    try {
      const result = await view.webContents.executeJavaScript(`
        (async () => {
          try {
            const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
            const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
            const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

            function getCookie(name) {
              const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
              return m ? decodeURIComponent(m[1]) : '';
            }
            async function generateSAPISIDHASH(origin) {
              const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
              if (!sapisid) return '';
              const ts = Math.floor(Date.now() / 1000);
              const str = ts + ' ' + sapisid + ' ' + origin;
              const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
              const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
              return 'SAPISIDHASH ' + ts + '_' + hash;
            }

            const origin = 'https://music.youtube.com';
            const auth = await generateSAPISIDHASH(origin);

            const headers = {
              'Content-Type': 'application/json',
              'X-Goog-Authuser': '0',
            };
            if (auth) headers['Authorization'] = auth;
            const pageId = context?.user?.onBehalfOfUser;
            if (pageId) headers['X-Goog-PageId'] = pageId;

            const body = JSON.stringify({
              context: context,
              playlistId: ${JSON.stringify(pid)},
              actions: [{
                action: 'ACTION_SET_PLAYLIST_NAME',
                playlistName: ${JSON.stringify(newTitle)}
              }]
            });

            const resp = await fetch(
              'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false&key=' + apiKey,
              { method: 'POST', headers, body, credentials: 'include' }
            );
            const data = await resp.json();
            return { ok: resp.ok, data };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        })()
      `)
      console.log(`[IPC] rename-playlist result:`, result)
      return !!result?.ok
    } catch (e) {
      console.error(`[IPC] yt-data:rename-playlist error:`, e)
      return false
    }
  })

  // ── yt-data:remove-from-playlist ───────────────────────────────────────────
  // Uses ytmView's authenticated session. Requires setVideoId (YouTube's unique
  // playlist entry identifier) — without it, removal cannot work.

  ipcMain.handle('yt-data:remove-from-playlist', async (_event, videoId: string, playlistId: string, setVideoId?: string) => {
    console.log(`[IPC] yt-data:remove-from-playlist — videoId=${videoId} playlistId=${playlistId} setVideoId=${setVideoId ?? '(none)'}`)
    if (!videoId || !playlistId) { console.error('[IPC] remove-from-playlist: missing args'); return false }
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId

    // If we don't have setVideoId, we need to fetch it from the playlist
    let resolvedSetVideoId = setVideoId
    if (!resolvedSetVideoId) {
      try {
        // First try via service
        const svc = getService()
        if (svc?.isReady) {
          const detail = await svc.getPlaylist(pid.startsWith('PL') ? `VL${pid}` : pid)
          const found = detail?.tracks?.find(t => t.videoId === videoId)
          resolvedSetVideoId = found?.setVideoId
        }
      } catch (e) {
        console.error('[IPC] remove-from-playlist: service resolve failed', e)
      }
    }

    // Fallback: resolve setVideoId directly via InnerTube browse in ytmView
    if (!resolvedSetVideoId) {
      try {
        const browseId = pid.startsWith('PL') ? `VL${pid}` : `VL${pid}`
        resolvedSetVideoId = await view.webContents.executeJavaScript(`
          (async () => {
            try {
              const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
              const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
              const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

              function getCookie(name) {
                const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
                return m ? decodeURIComponent(m[1]) : '';
              }
              async function generateSAPISIDHASH(origin) {
                const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
                if (!sapisid) return '';
                const ts = Math.floor(Date.now() / 1000);
                const str = ts + ' ' + sapisid + ' ' + origin;
                const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
                const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
                return 'SAPISIDHASH ' + ts + '_' + hash;
              }

              const origin = 'https://music.youtube.com';
              const auth = await generateSAPISIDHASH(origin);
              const headers = { 'Content-Type': 'application/json', 'X-Goog-Authuser': '0' };
              if (auth) headers['Authorization'] = auth;

              const resp = await fetch(
                'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false&key=' + apiKey,
                { method: 'POST', headers, body: JSON.stringify({ context, browseId: ${JSON.stringify(browseId)} }), credentials: 'include' }
              );
              const data = await resp.json();
              const jsonStr = JSON.stringify(data);
              // Search for the videoId and extract its associated setVideoId
              const regex = new RegExp('"videoId"\\\\s*:\\\\s*"${videoId}"[^}]*?"playlistSetVideoId"\\\\s*:\\\\s*"([^"]+)"');
              const match = jsonStr.match(regex);
              if (match) return match[1];
              // Alternative: search for setVideoId near the videoId
              const regex2 = new RegExp('"playlistSetVideoId"\\\\s*:\\\\s*"([^"]+)"[^}]*?"videoId"\\\\s*:\\\\s*"${videoId}"');
              const match2 = jsonStr.match(regex2);
              if (match2) return match2[1];
              // Brute force: find all setVideoId occurrences and match by proximity to videoId
              const allSets = [...jsonStr.matchAll(/"playlistSetVideoId"\\s*:\\s*"([^"]+)"/g)];
              const vidIdx = jsonStr.indexOf('"' + ${JSON.stringify(videoId)} + '"');
              if (vidIdx >= 0 && allSets.length > 0) {
                let closest = allSets[0];
                let minDist = Math.abs(allSets[0].index - vidIdx);
                for (const s of allSets) {
                  const dist = Math.abs(s.index - vidIdx);
                  if (dist < minDist) { minDist = dist; closest = s; }
                }
                if (minDist < 500) return closest[1];
              }
              return null;
            } catch (e) { return null; }
          })()
        `)
        if (resolvedSetVideoId) {
          console.log(`[IPC] remove-from-playlist: resolved setVideoId via InnerTube browse: ${resolvedSetVideoId}`)
        }
      } catch (e) {
        console.error('[IPC] remove-from-playlist: InnerTube browse resolve failed', e)
      }
    }

    if (!resolvedSetVideoId) {
      console.error('[IPC] remove-from-playlist: could not resolve setVideoId for', videoId)
      return false
    }

    try {
      const result = await view.webContents.executeJavaScript(`
        (async () => {
          try {
            const ytcfg = window.ytcfg?.get?.('INNERTUBE_API_KEY') ? window.ytcfg : null;
            const apiKey = ytcfg?.get?.('INNERTUBE_API_KEY') || '';
            const context = ytcfg?.get?.('INNERTUBE_CONTEXT') || {};

            function getCookie(name) {
              const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
              return m ? decodeURIComponent(m[1]) : '';
            }
            async function generateSAPISIDHASH(origin) {
              const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
              if (!sapisid) return '';
              const ts = Math.floor(Date.now() / 1000);
              const str = ts + ' ' + sapisid + ' ' + origin;
              const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
              const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
              return 'SAPISIDHASH ' + ts + '_' + hash;
            }

            const origin = 'https://music.youtube.com';
            const auth = await generateSAPISIDHASH(origin);

            const headers = { 'Content-Type': 'application/json', 'X-Goog-Authuser': '0' };
            if (auth) headers['Authorization'] = auth;
            const pageId = context?.user?.onBehalfOfUser;
            if (pageId) headers['X-Goog-PageId'] = pageId;

            const body = JSON.stringify({
              context: context,
              playlistId: ${JSON.stringify(pid)},
              actions: [{ setVideoId: ${JSON.stringify(resolvedSetVideoId)}, action: 'ACTION_REMOVE_VIDEO' }]
            });

            const resp = await fetch(
              'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false&key=' + apiKey,
              { method: 'POST', headers, body, credentials: 'include' }
            );
            const data = await resp.json();
            const hasToastAction = Array.isArray(data.actions) &&
              data.actions.some(a => a.addToToastAction || a.openPopupAction);
            const hasPlaylistEditResults = Array.isArray(data.playlistEditResults);
            const hasError = !!data.error;
            return { ok: resp.ok, status: resp.status, hasToastAction, hasPlaylistEditResults, hasError, statusField: data.status };
          } catch (e) {
            return { ok: false, error: e.message };
          }
        })()
      `)
      console.log(`[IPC] remove-from-playlist result:`, result)
      if (result?.ok && !result?.hasError && (result?.hasToastAction || result?.hasPlaylistEditResults || result?.statusField === 'STATUS_SUCCEEDED')) {
        return true
      }
      console.error('[IPC] remove-from-playlist: YouTube returned failure', result)
      return false
    } catch (e) {
      console.error(`[IPC] yt-data:remove-from-playlist error:`, e)
      return false
    }
  })
  // ═══════════════════════════════════════════════════════════════════════════
  // Settings, Equalizer & Audio — Phase 6
  // ═══════════════════════════════════════════════════════════════════════════

  // ── Settings ─────────────────────────────────────────────────────────────────

  ipcMain.handle('settings:get-all', () => {
    return getAllSettings()
  })

  ipcMain.handle('settings:get', (_event, key: string) => {
    return getSetting(key as keyof import('../../shared/types').LunaSettings)
  })

  ipcMain.handle('settings:set', (_event, key: string, value: unknown) => {
    setSetting(key as keyof import('../../shared/types').LunaSettings, value as never)
    // Broadcast change to all renderer windows
    win.webContents.send('settings:changed', key, value)
  })

  ipcMain.handle('settings:reset', () => {
    resetSettings()
  })

  // ── Equalizer ────────────────────────────────────────────────────────────────

  ipcMain.on('eq:set-bands', (_event, bands: EQBands) => {
    // Update in store
    const playback = getSetting('playback')
    playback.eqCustomBands = bands
    setSetting('playback', playback)
    // Apply to audio engine in ytmView
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setBands(${JSON.stringify(bands)})`
      ).catch(() => { /* ignore if not yet injected */ })
    }
  })

  ipcMain.handle('eq:get-bands', () => {
    return getSetting('playback').eqCustomBands
  })

  ipcMain.on('eq:set-enabled', (_event, enabled: boolean) => {
    const playback = getSetting('playback')
    playback.eqEnabled = enabled
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setEnabled(${enabled})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.handle('eq:get-presets', () => {
    return getEQPresets()
  })

  ipcMain.handle('eq:save-preset', (_event, name: string, bands: EQBands) => {
    return saveEQPreset(name, bands)
  })

  ipcMain.handle('eq:delete-preset', (_event, id: number) => {
    deleteEQPreset(id)
  })

  // ── Audio Enhancement (Audio Revision) ───────────────────────────────────────

  ipcMain.on('audio:set-preamp', (_event, gain: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.preampGain = Math.max(-12, Math.min(6, gain))
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setPreamp(${playback.soundEnhancement.preampGain})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-bass-boost', (_event, enabled: boolean, gain?: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.bassBoost = enabled
    if (gain !== undefined) playback.soundEnhancement.bassBoostGain = gain
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setBassBoost(${enabled}, ${gain ?? playback.soundEnhancement.bassBoostGain})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-loudness-norm', (_event, mode: LoudnessNormMode) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.loudnessNorm = mode
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setLoudnessNorm('${mode}')`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-stereo-widening', (_event, enabled: boolean, amount?: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.stereoWidening = enabled
    if (amount !== undefined) playback.soundEnhancement.stereoWideningAmount = amount
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setStereoWidening(${enabled}, ${amount ?? playback.soundEnhancement.stereoWideningAmount})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-crossfeed', (_event, enabled: boolean, amount?: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.crossfeedEnabled = enabled
    if (amount !== undefined) playback.soundEnhancement.crossfeedAmount = amount
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setCrossfeed(${enabled}, ${amount ?? playback.soundEnhancement.crossfeedAmount})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-haas', (_event, enabled: boolean, delayMs?: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.haasEffectEnabled = enabled
    if (delayMs !== undefined) playback.soundEnhancement.haasDelayMs = delayMs
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setHaasEffect(${enabled}, ${delayMs ?? playback.soundEnhancement.haasDelayMs})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.on('audio:set-crossfade', (_event, enabled: boolean, duration?: number) => {
    const playback = getSetting('playback')
    playback.soundEnhancement.crossfadeEnabled = enabled
    if (duration !== undefined) playback.soundEnhancement.crossfadeDuration = duration
    setSetting('playback', playback)
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.executeJavaScript(
        `window.__lunaEQ && window.__lunaEQ.setCrossfade(${enabled}, ${duration ?? playback.soundEnhancement.crossfadeDuration})`
      ).catch(() => { /* ignore */ })
    }
  })

  ipcMain.handle('audio:get-state', () => {
    return getSetting('playback').soundEnhancement
  })

  ipcMain.handle('audio:get-quality', async () => {
    if (!view || view.webContents.isDestroyed()) return null
    try {
      const info = await view.webContents.executeJavaScript(
        `window.__lunaEQ ? window.__lunaEQ.getAudioInfo() : null`
      )
      if (!info) return null
      return {
        codec: 'opus', // YouTube Music primarily uses Opus
        bitrate: 0,    // Will be enriched by InnerTube when available
        sampleRate: info.sampleRate,
        channelCount: info.channelCount,
        quality: info.sampleRate >= 48000 ? 'high' : 'normal',
      }
    } catch {
      return null
    }
  })

  // ── FLAC Playback ─────────────────────────────────────────────────────────

  ipcMain.handle('flac:play', async (_event, filePath: string) => {
    try {
      const { decodeFLACtoWAV, cleanupTempWAV } = await import('../flac')
      const wavPath = await decodeFLACtoWAV(filePath)

      if (view && !view.webContents.isDestroyed()) {
        // Load the decoded WAV into the BrowserView as an audio source
        const fileUrl = `file://${wavPath.replace(/\\/g, '/')}`
        await view.webContents.executeJavaScript(`
          (function() {
            var audio = document.querySelector('video') || document.createElement('audio');
            if (audio.tagName === 'AUDIO') {
              document.body.appendChild(audio);
            }
            audio.src = ${JSON.stringify(fileUrl)};
            audio.play().catch(function(e) {
              console.error('[Luna FLAC] Play failed:', e);
            });
          })();
        `)

        // Clean up temp file after 10 minutes (song should be done by then)
        setTimeout(() => cleanupTempWAV(wavPath), 600_000)
        return true
      }
      return false
    } catch (err) {
      console.error('[Luna FLAC] Play failed:', err)
      return false
    }
  })
}

// ─── Temizlik ─────────────────────────────────────────────────────────────────

export function unregisterIpcHandlers(): void {
  if (volumeEnforceTimer) { clearInterval(volumeEnforceTimer); volumeEnforceTimer = null }
  winEventCleanups.forEach(fn => fn())
  winEventCleanups.length = 0
  ipcMain.removeAllListeners('window:minimize')
  ipcMain.removeAllListeners('window:maximize')
  ipcMain.removeAllListeners('window:close')
  ipcMain.removeAllListeners('window:reload')
  ipcMain.removeHandler('window:is-maximized')

  ipcMain.removeAllListeners('navigation:go-back')
  ipcMain.removeAllListeners('navigation:go-forward')
  ipcMain.removeAllListeners('navigation:search')
  ipcMain.removeAllListeners('navigation:navigate-to')
  ipcMain.removeAllListeners('navigation:play-url')

  ipcMain.removeHandler('ytm:navigate')

  ipcMain.removeAllListeners('now-playing:changed')
  ipcMain.removeAllListeners('playback:state-changed')
  ipcMain.removeAllListeners('volume:changed')
  ipcMain.removeAllListeners('player:command')

  ipcMain.removeHandler('player:get-now-playing')
  ipcMain.removeHandler('player:get-volume')

  ipcMain.removeAllListeners('queue:changed')
  ipcMain.removeHandler('queue:get')
  ipcMain.removeAllListeners('queue:skip-to')
  ipcMain.removeAllListeners('queue:remove')
  ipcMain.removeAllListeners('queue:move')

  ipcMain.removeAllListeners('playlists:changed')
  ipcMain.removeHandler('playlists:get')

  ipcMain.removeAllListeners('home-feed:changed')
  ipcMain.removeHandler('home-feed:get')

  ipcMain.removeAllListeners('lyrics:changed')
  ipcMain.removeHandler('lyrics:get')

  ipcMain.removeAllListeners('user-info:changed')
  ipcMain.removeHandler('user-info:get')

  ipcMain.removeAllListeners('innertube:response')
  ipcMain.removeAllListeners('play-item')

  ipcMain.removeAllListeners('auth:open-login')
  ipcMain.removeAllListeners('auth:open-login-external')
  ipcMain.removeAllListeners('auth:refresh')
  ipcMain.removeAllListeners('auth:sign-out')

  ipcMain.removeAllListeners('mini-player:toggle')
  ipcMain.removeAllListeners('mini-player:close')

  // youtubei.js handlers
  ipcMain.removeHandler('yt-data:library')
  ipcMain.removeHandler('yt-data:subscribed-artists')
  ipcMain.removeHandler('yt-data:home-feed')
  ipcMain.removeHandler('yt-data:playlists')
  ipcMain.removeHandler('yt-data:playlist')
  ipcMain.removeHandler('yt-data:lyrics')
  ipcMain.removeHandler('yt-data:search')
  ipcMain.removeHandler('yt-data:user')
  ipcMain.removeHandler('yt-data:up-next')
  ipcMain.removeHandler('yt-data:browse-detail')
  ipcMain.removeHandler('yt-data:album')
  ipcMain.removeHandler('yt-data:artist')
  ipcMain.removeHandler('yt-data:track-info')
  ipcMain.removeHandler('yt-data:add-to-playlist')
  ipcMain.removeHandler('yt-data:create-playlist')
  ipcMain.removeHandler('yt-data:delete-playlist')
  ipcMain.removeHandler('yt-data:rename-playlist')
  ipcMain.removeHandler('yt-data:remove-from-playlist')

  // Settings / EQ / Audio (Phase 6)
  ipcMain.removeHandler('settings:get-all')
  ipcMain.removeHandler('settings:get')
  ipcMain.removeHandler('settings:set')
  ipcMain.removeHandler('settings:reset')
  ipcMain.removeAllListeners('eq:set-bands')
  ipcMain.removeHandler('eq:get-bands')
  ipcMain.removeAllListeners('eq:set-enabled')
  ipcMain.removeHandler('eq:get-presets')
  ipcMain.removeHandler('eq:save-preset')
  ipcMain.removeHandler('eq:delete-preset')
  ipcMain.removeAllListeners('audio:set-preamp')
  ipcMain.removeAllListeners('audio:set-bass-boost')
  ipcMain.removeAllListeners('audio:set-loudness-norm')
  ipcMain.removeAllListeners('audio:set-stereo-widening')
  ipcMain.removeAllListeners('audio:set-crossfeed')
  ipcMain.removeAllListeners('audio:set-haas')
  ipcMain.removeAllListeners('audio:set-crossfade')
  ipcMain.removeHandler('audio:get-state')
  ipcMain.removeHandler('audio:get-quality')
  ipcMain.removeHandler('flac:play')
}
