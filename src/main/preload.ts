import { contextBridge, ipcRenderer } from 'electron'
import type {
  NowPlaying,
  QueueTrack,
  PlaylistItem,
  HomeFeedSection,
  LyricsLine,
  UserInfo,
  HomeSection,
  PlaylistSummary,
  YTUserInfo,
  PlaylistDetail,
  BrowseDetail,
  SearchResults,
  QueueItem,
  YtmNavigateParams,
  ArtistDetail,
  LunaSettings,
  EQBands,
  EQPreset,
  SoundEnhancement,
  LoudnessNormMode,
  AudioQualityInfo,
} from '../shared/types'

// ─── Renderer Process Preload ─────────────────────────────────────────────────
// Ana BrowserWindow'un renderer'ı (React — tam Luna UI) içindir.
// YouTube Music DOM'una dokunmaz — o işi preload-ytm.ts yapar.
//
// contextIsolation: true  → window.lunaAPI üzerinden erişilir
// nodeIntegration: false  → Node.js renderer'da yoktur

contextBridge.exposeInMainWorld('lunaAPI', {
  // ── Window Kontrolleri ────────────────────────────────────────────────────

  minimize(): void {
    ipcRenderer.send('window:minimize')
  },

  maximize(): void {
    ipcRenderer.send('window:maximize')
  },

  close(): void {
    ipcRenderer.send('window:close')
  },

  reload(): void {
    ipcRenderer.send('window:reload')
  },

  isMaximized(): Promise<boolean> {
    return ipcRenderer.invoke('window:is-maximized')
  },

  onMaximizeChange(callback: (isMaximized: boolean) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, v: boolean): void => callback(v)
    ipcRenderer.on('window:maximize-changed', handler)
    return () => ipcRenderer.removeListener('window:maximize-changed', handler)
  },

  // ── Navigation ──────────────────────────────────────────────────────────

  navigation: {
    goBack(): void {
      ipcRenderer.send('navigation:go-back')
    },
    goForward(): void {
      ipcRenderer.send('navigation:go-forward')
    },
    search(query: string): void {
      ipcRenderer.send('navigation:search', query)
    },
    navigateTo(url: string): void {
      ipcRenderer.send('navigation:navigate-to', url)
    },
    playUrl(url: string): void {
      ipcRenderer.send('navigation:play-url', url)
    },
    playItem(title: string, url: string): void {
      ipcRenderer.send('play-item', { title, url })
    },
  },

  onNavigationStateChanged(
    callback: (state: { canGoBack: boolean; canGoForward: boolean }) => void,
  ): () => void {
    const handler = (
      _e: Electron.IpcRendererEvent,
      state: { canGoBack: boolean; canGoForward: boolean },
    ): void => callback(state)
    ipcRenderer.on('navigation:state-changed', handler)
    return () => ipcRenderer.removeListener('navigation:state-changed', handler)
  },

  // ── Now Playing ─────────────────────────────────────────────────────────

  onNowPlayingChanged(callback: (data: NowPlaying) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, data: NowPlaying): void => callback(data)
    ipcRenderer.on('now-playing:update', handler)
    return () => ipcRenderer.removeListener('now-playing:update', handler)
  },

  onPlayerDetails(callback: (details: {
    title: string
    artist: string
    albumArt: string
    duration: number
    videoId: string
    artistId: string
    albumBrowseId: string
  }) => void): () => void {
    const handler = (
      _e: Electron.IpcRendererEvent,
      details: { title: string; artist: string; albumArt: string; duration: number; videoId: string; artistId: string; albumBrowseId: string },
    ): void => callback(details)
    ipcRenderer.on('innertube:player-details', handler)
    return () => ipcRenderer.removeListener('innertube:player-details', handler)
  },

  onPlaybackStateChanged(callback: (isPlaying: boolean) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, v: boolean): void => callback(v)
    ipcRenderer.on('playback:update', handler)
    return () => ipcRenderer.removeListener('playback:update', handler)
  },

  getNowPlaying(): Promise<NowPlaying | null> {
    return ipcRenderer.invoke('player:get-now-playing')
  },

  // ── Player Kontrolleri ──────────────────────────────────────────────────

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
    play(): void {
      ipcRenderer.send('player:command', { action: 'play' })
    },
    pause(): void {
      ipcRenderer.send('player:command', { action: 'pause' })
    },
    toggleLike(): void {
      ipcRenderer.send('player:command', { action: 'toggle-like' })
    },
    toggleShuffle(): void {
      ipcRenderer.send('player:command', { action: 'toggle-shuffle' })
    },
    toggleRepeat(): void {
      ipcRenderer.send('player:command', { action: 'toggle-repeat' })
    },
    seekTo(seconds: number): void {
      ipcRenderer.send('player:command', { action: 'seek', value: seconds })
    },
    setVolume(level: number): void {
      ipcRenderer.send('player:command', { action: 'set-volume', value: level })
    },
    getVolume(): Promise<number> {
      return ipcRenderer.invoke('player:get-volume')
    },
  },

  // ── Queue ───────────────────────────────────────────────────────────────

  getQueue(): Promise<QueueTrack[]> {
    return ipcRenderer.invoke('queue:get')
  },

  onQueueChanged(callback: (queue: QueueTrack[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, queue: QueueTrack[]): void => callback(queue)
    ipcRenderer.on('queue:update', handler)
    return () => ipcRenderer.removeListener('queue:update', handler)
  },

  skipToQueueIndex(index: number, title?: string, artist?: string): void {
    ipcRenderer.send('queue:skip-to', index, title ?? '', artist ?? '')
  },

  removeFromQueue(index: number): void {
    ipcRenderer.send('queue:remove', index)
  },

  moveQueueItem(fromIndex: number, toIndex: number): void {
    ipcRenderer.send('queue:move', fromIndex, toIndex)
  },

  // ── Playlists (DOM fallback) ─────────────────────────────────────────────

  getPlaylists(): Promise<PlaylistItem[]> {
    return ipcRenderer.invoke('playlists:get')
  },

  onPlaylistsChanged(callback: (playlists: PlaylistItem[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, playlists: PlaylistItem[]): void => callback(playlists)
    ipcRenderer.on('playlists:update', handler)
    return () => ipcRenderer.removeListener('playlists:update', handler)
  },

  // ── Home Feed (DOM fallback) ─────────────────────────────────────────────

  getHomeFeed(): Promise<HomeFeedSection[]> {
    return ipcRenderer.invoke('home-feed:get')
  },

  onHomeFeedChanged(callback: (sections: HomeFeedSection[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, sections: HomeFeedSection[]): void => callback(sections)
    ipcRenderer.on('home-feed:update', handler)
    return () => ipcRenderer.removeListener('home-feed:update', handler)
  },

  // ── Lyrics (DOM fallback) ────────────────────────────────────────────────

  getLyrics(): Promise<LyricsLine[]> {
    return ipcRenderer.invoke('lyrics:get')
  },

  onLyricsChanged(callback: (lines: LyricsLine[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, lines: LyricsLine[]): void => callback(lines)
    ipcRenderer.on('lyrics:update', handler)
    return () => ipcRenderer.removeListener('lyrics:update', handler)
  },

  // ── User Info (DOM fallback) ─────────────────────────────────────────────

  getUserInfo(): Promise<UserInfo> {
    return ipcRenderer.invoke('user-info:get')
  },

  // ── Auth ────────────────────────────────────────────────────────────────

  auth: {
    openLogin(): void {
      ipcRenderer.send('auth:open-login')
    },
    openLoginExternal(): void {
      ipcRenderer.send('auth:open-login-external')
    },
    refresh(): void {
      ipcRenderer.send('auth:refresh')
    },
    signOut(): void {
      ipcRenderer.send('auth:sign-out')
    },
  },

  onUserInfoChanged(callback: (userInfo: UserInfo) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, userInfo: UserInfo): void => callback(userInfo)
    ipcRenderer.on('user-info:update', handler)
    return () => ipcRenderer.removeListener('user-info:update', handler)
  },

  onLoginComplete(callback: () => void): () => void {
    const handler = (): void => callback()
    ipcRenderer.on('auth:login-complete', handler)
    return () => ipcRenderer.removeListener('auth:login-complete', handler)
  },

  // ── Mini Player ─────────────────────────────────────────────────────────

  miniPlayer: {
    toggle(): void {
      ipcRenderer.send('mini-player:toggle')
    },
    onStateChanged(callback: (isOpen: boolean) => void): () => void {
      const handler = (_e: Electron.IpcRendererEvent, isOpen: boolean): void =>
        callback(isOpen)
      ipcRenderer.on('mini-player:state', handler)
      return () => ipcRenderer.removeListener('mini-player:state', handler)
    },
  },

  // ═══════════════════════════════════════════════════════════════════════
  // youtubei.js data layer — Phase 5.3
  // ═══════════════════════════════════════════════════════════════════════

  /** Direct invoke calls to YouTubeMusicService in the main process. */
  data: {
    getHomeFeed(): Promise<HomeSection[] | { error: string }> {
      return ipcRenderer.invoke('yt-data:home-feed')
    },

    getExploreFeed(): Promise<HomeSection[] | { error: string }> {
      return ipcRenderer.invoke('yt-data:explore-feed')
    },

    getPlaylists(): Promise<PlaylistSummary[] | { error: string }> {
      return ipcRenderer.invoke('yt-data:playlists')
    },

    getPlaylist(id: string): Promise<PlaylistDetail | null> {
      return ipcRenderer.invoke('yt-data:playlist', id)
    },

    getBrowseDetail(browseId: string): Promise<BrowseDetail | null> {
      return ipcRenderer.invoke('yt-data:browse-detail', browseId)
    },

    getAlbum(browseId: string): Promise<BrowseDetail | null> {
      return ipcRenderer.invoke('yt-data:album', browseId)
    },

    getLibrary(): Promise<HomeSection[] | { error: string }> {
      return ipcRenderer.invoke('yt-data:library')
    },

    getSubscribedArtists(): Promise<HomeItem[] | { error: string }> {
      return ipcRenderer.invoke('yt-data:subscribed-artists')
    },

    getLyrics(videoId: string): Promise<LyricsLine[]> {
      return ipcRenderer.invoke('yt-data:lyrics', videoId)
    },

    search(query: string, filter?: string): Promise<SearchResults | { error: string }> {
      return ipcRenderer.invoke('yt-data:search', query, filter)
    },

    getUser(): Promise<YTUserInfo | null> {
      return ipcRenderer.invoke('yt-data:user')
    },

    getUpNext(videoId: string): Promise<QueueItem[]> {
      return ipcRenderer.invoke('yt-data:up-next', videoId)
    },

    getArtist(artistId: string): Promise<ArtistDetail | null> {
      return ipcRenderer.invoke('yt-data:artist', artistId)
    },

    getTrackInfo(videoId: string): Promise<{ artistId: string; albumBrowseId: string } | null> {
      return ipcRenderer.invoke('yt-data:track-info', videoId)
    },

    addToPlaylist(videoId: string, playlistId: string): Promise<boolean> {
      return ipcRenderer.invoke('yt-data:add-to-playlist', videoId, playlistId)
    },

    removeFromPlaylist(videoId: string, playlistId: string, setVideoId?: string): Promise<boolean> {
      return ipcRenderer.invoke('yt-data:remove-from-playlist', videoId, playlistId, setVideoId)
    },

    createPlaylist(title: string, videoIds?: string[]): Promise<string | null> {
      return ipcRenderer.invoke('yt-data:create-playlist', title, videoIds)
    },

    deletePlaylist(playlistId: string): Promise<boolean> {
      return ipcRenderer.invoke('yt-data:delete-playlist', playlistId)
    },

    renamePlaylist(playlistId: string, newTitle: string): Promise<boolean> {
      return ipcRenderer.invoke('yt-data:rename-playlist', playlistId, newTitle)
    },
  },

  /** Navigate ytmView to a specific video / playlist / browse target. */
  ytm: {
    navigate(params: YtmNavigateParams): void {
      ipcRenderer.invoke('ytm:navigate', params).catch((e: unknown) => {
        console.error('[Preload] ytm:navigate failed:', e)
      })
    },
  },

  // ── youtubei.js push event listeners ─────────────────────────────────────

  onYtHomeFeedUpdated(callback: (sections: HomeSection[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, sections: HomeSection[]): void => callback(sections)
    ipcRenderer.on('yt-data:home-feed-updated', handler)
    return () => ipcRenderer.removeListener('yt-data:home-feed-updated', handler)
  },

  onYtPlaylistsUpdated(callback: (playlists: PlaylistSummary[]) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, playlists: PlaylistSummary[]): void => callback(playlists)
    ipcRenderer.on('yt-data:playlists-updated', handler)
    return () => ipcRenderer.removeListener('yt-data:playlists-updated', handler)
  },

  onYtUserUpdated(callback: (user: YTUserInfo | null) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, user: YTUserInfo | null): void => callback(user)
    ipcRenderer.on('yt-data:user-updated', handler)
    return () => ipcRenderer.removeListener('yt-data:user-updated', handler)
  },

  // ═══════════════════════════════════════════════════════════════════════
  // Settings, Equalizer & Audio — Phase 6
  // ═══════════════════════════════════════════════════════════════════════

  settings: {
    getAll(): Promise<LunaSettings> {
      return ipcRenderer.invoke('settings:get-all')
    },
    get<K extends keyof LunaSettings>(key: K): Promise<LunaSettings[K]> {
      return ipcRenderer.invoke('settings:get', key)
    },
    set<K extends keyof LunaSettings>(key: K, value: LunaSettings[K]): Promise<void> {
      return ipcRenderer.invoke('settings:set', key, value)
    },
    reset(): Promise<void> {
      return ipcRenderer.invoke('settings:reset')
    },
    onChanged(callback: (key: string, value: unknown) => void): () => void {
      const handler = (_e: Electron.IpcRendererEvent, key: string, value: unknown): void =>
        callback(key, value)
      ipcRenderer.on('settings:changed', handler)
      return () => ipcRenderer.removeListener('settings:changed', handler)
    },
  },

  eq: {
    setBands(bands: EQBands): void {
      ipcRenderer.send('eq:set-bands', bands)
    },
    getBands(): Promise<EQBands> {
      return ipcRenderer.invoke('eq:get-bands')
    },
    setEnabled(enabled: boolean): void {
      ipcRenderer.send('eq:set-enabled', enabled)
    },
    getPresets(): Promise<EQPreset[]> {
      return ipcRenderer.invoke('eq:get-presets')
    },
    savePreset(name: string, bands: EQBands): Promise<number> {
      return ipcRenderer.invoke('eq:save-preset', name, bands)
    },
    deletePreset(id: number): Promise<void> {
      return ipcRenderer.invoke('eq:delete-preset', id)
    },
  },

  audio: {
    setPreamp(gain: number): void {
      ipcRenderer.send('audio:set-preamp', gain)
    },
    setBassBoost(enabled: boolean, gain?: number): void {
      ipcRenderer.send('audio:set-bass-boost', enabled, gain)
    },
    setLoudnessNorm(mode: LoudnessNormMode): void {
      ipcRenderer.send('audio:set-loudness-norm', mode)
    },
    setStereoWidening(enabled: boolean, amount?: number): void {
      ipcRenderer.send('audio:set-stereo-widening', enabled, amount)
    },
    setCrossfeed(enabled: boolean, amount?: number): void {
      ipcRenderer.send('audio:set-crossfeed', enabled, amount)
    },
    setHaasEffect(enabled: boolean, delayMs?: number): void {
      ipcRenderer.send('audio:set-haas', enabled, delayMs)
    },
    setCrossfade(enabled: boolean, duration?: number): void {
      ipcRenderer.send('audio:set-crossfade', enabled, duration)
    },
    getState(): Promise<SoundEnhancement> {
      return ipcRenderer.invoke('audio:get-state')
    },
    getQuality(): Promise<AudioQualityInfo | null> {
      return ipcRenderer.invoke('audio:get-quality')
    },
    onQualityChanged(callback: (info: AudioQualityInfo) => void): () => void {
      const handler = (_e: Electron.IpcRendererEvent, info: AudioQualityInfo): void =>
        callback(info)
      ipcRenderer.on('audio:quality-update', handler)
      return () => ipcRenderer.removeListener('audio:quality-update', handler)
    },
  },

  flac: {
    playFile(filePath: string): Promise<boolean> {
      return ipcRenderer.invoke('flac:play', filePath)
    },
  },
})

// ─── TypeScript Global ────────────────────────────────────────────────────────
declare global {
  interface Window {
    lunaAPI: import('../shared/types').LunaAPI
  }
}
