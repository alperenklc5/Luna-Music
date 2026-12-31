// ─── Luna Music — Shared Types ────────────────────────────────────────────────

// ── Now Playing ───────────────────────────────────────────────────────────────

export interface NowPlaying {
  title: string
  artist: string
  album: string
  albumArt: string           // URL — yüksek çözünürlük
  duration: number           // saniye
  currentTime: number        // saniye
  isPlaying: boolean
  isLiked: boolean
  repeatMode: 'none' | 'one' | 'all'
  isShuffled: boolean
  volume: number             // 0–100
  videoId?: string           // YouTube video ID — set from URL or InnerTube player endpoint
  artistId?: string          // YTM artist browse ID (UC...) — extracted from player bar byline
  albumBrowseId?: string     // YTM album browse ID (MPRE.../OLAK...) — extracted from player bar byline
}

export const EMPTY_NOW_PLAYING: NowPlaying = {
  title: '',
  artist: '',
  album: '',
  albumArt: '',
  duration: 0,
  currentTime: 0,
  isPlaying: false,
  isLiked: false,
  repeatMode: 'none',
  isShuffled: false,
  volume: 100,
  videoId: '',
}

// ── Queue ────────────────────────────────────────────────────────────────────

export interface QueueTrack {
  title: string
  artist: string
  albumArt: string
  duration: string          // formatted "3:42"
  isPlaying: boolean        // currently playing track
}

// ── Playlists (DOM scraping fallback) ────────────────────────────────────────

export interface PlaylistItem {
  title: string
  thumbnail: string         // small icon URL or empty
  url: string               // YTM URL to navigate to
}

// ── Home Feed (DOM scraping fallback) ────────────────────────────────────────

export interface HomeFeedCard {
  title: string
  subtitle: string
  thumbnail: string
  url: string               // YTM URL
}

export interface HomeFeedSection {
  title: string
  items: HomeFeedCard[]
}

// ── Album/Playlist Detail ────────────────────────────────────────────────────

export interface DetailTrack {
  index: number
  title: string
  artist: string
  album: string
  duration: string          // formatted "3:42"
  albumArt: string
  isPlaying: boolean
}

export interface AlbumDetail {
  type: 'album' | 'playlist'
  title: string
  artist: string
  thumbnail: string
  year: string
  trackCount: string
  duration: string
  tracks: DetailTrack[]
}

// ── Lyrics (DOM scraping / legacy) ───────────────────────────────────────────

export interface LyricsLine {
  text: string
  isActive: boolean
  isPast: boolean
  startTimeMs?: number  // ms from song start; present when lyrics are synced
}

// ── Cookie Import ─────────────────────────────────────────────────────────────

export interface CookieImportResult {
  success: boolean
  imported: number
  skipped: number
  message: string
}

// ── User Info (DOM scraping / legacy) ────────────────────────────────────────

export interface UserInfo {
  name: string
  avatar: string
  isSignedIn: boolean
}

// ── Navigation ────────────────────────────────────────────────────────────────

export interface NavigationState {
  canGoBack: boolean
  canGoForward: boolean
}

// ── Navigation View ──────────────────────────────────────────────────────────

export type ViewType = 'home' | 'explore' | 'library' | 'search' | 'detail' | 'profile'

// ── Player Komutları ──────────────────────────────────────────────────────────

export type PlayerAction =
  | 'play'
  | 'pause'
  | 'toggle-play'
  | 'next'
  | 'previous'
  | 'toggle-like'
  | 'toggle-dislike'
  | 'toggle-shuffle'
  | 'toggle-repeat'
  | 'seek'
  | 'set-volume'

export interface PlayerCommand {
  action: PlayerAction
  value?: number
}

// ═══════════════════════════════════════════════════════════════════════════════
// youtubei.js data types — primary data layer (PHASE 5.3)
// ═══════════════════════════════════════════════════════════════════════════════

/** A single card in a home-feed section (from youtubei.js). */
export interface HomeItem {
  title: string
  subtitle: string
  thumbnail: string
  videoId?: string
  playlistId?: string
  browseId?: string
  /** 'video' = single track, 'playlist' = playlist/album, 'album' = browse album, 'unknown' */
  itemType: 'video' | 'playlist' | 'album' | 'unknown'
}

/** A horizontal carousel shelf on the home feed. */
export interface HomeSection {
  title: string
  items: HomeItem[]
}

/** A compact playlist entry (library list). */
export interface PlaylistSummary {
  id: string                // browse ID (e.g. VLPLxxxx) or playlist ID
  name: string
  thumbnail: string | null
  trackCount?: number
  author?: string           // playlist owner / creator name
}

/** A fully-loaded track within a playlist or album. */
export interface Track {
  videoId: string
  title: string
  artist: string
  album?: string
  duration: number          // seconds
  thumbnail: string
  setVideoId?: string       // YouTube's unique playlist entry ID (needed for removal)
}

/** A fully-loaded playlist with its track list. */
export interface PlaylistDetail {
  id: string
  title: string
  thumbnail: string
  trackCount: number
  tracks: Track[]
  author?: string           // playlist owner / creator name
}

/**
 * A fully-loaded album or playlist fetched for the home-feed DetailView.
 * Returned by getBrowseDetail() / yt-data:browse-detail.
 */
export interface BrowseDetail {
  id: string
  type: 'album' | 'playlist'
  title: string
  artist: string          // album artist or playlist author
  thumbnail: string
  year?: string           // album release year (4-digit string)
  trackCount: number
  tracks: Track[]
  playlistId?: string     // album's playlist ID (OLAK...) for queue context when playing tracks
}

/** Lyrics returned by youtubei.js. */
export interface Lyrics {
  synced: boolean
  lines: Array<{
    text: string
    startMs?: number
    endMs?: number
  }>
}

/** User account information from the InnerTube account endpoint. */
export interface YTUserInfo {
  name: string
  avatar: string | null
  email: string
  isPremium: boolean
}

/** A single item in the Up Next queue (from youtubei.js). */
export interface QueueItem {
  videoId: string
  title: string
  artist: string
  thumbnail: string
  duration: number          // seconds
}

/** Structured search results. */
export interface SearchResults {
  songs: Track[]
  albums: HomeItem[]
  playlists: HomeItem[]
  artists: HomeItem[]
}

/** A song row in an artist's popular songs list. */
export interface ArtistSong {
  videoId: string
  title: string
  artist: string
  album?: string
  duration: number     // seconds
  thumbnail: string
}

/** Full artist page data returned by getArtist(). */
export interface ArtistDetail {
  artistId: string
  name: string
  description?: string
  subscribers?: string   // e.g. "1.2M subscribers"
  thumbnail?: string     // artist avatar/photo
  banner?: string        // wide banner image
  songs: ArtistSong[]    // top songs (up to 5)
  albums: HomeItem[]     // album cards
  singles: HomeItem[]    // singles & EPs
}

/**
 * Discriminated union that identifies the source of a context-menu trigger.
 * Used to pass enough data from the triggering component up to App.tsx,
 * which then builds the appropriate ContextMenuItem[] list.
 */
export type ContextMenuSource =
  | { type: 'card'; item: HomeItem }
  | { type: 'browse-track'; track: Track; browseType: 'album' | 'playlist'; browseId: string }
  | { type: 'playlist-track'; track: Track; playlistId: string }
  | { type: 'playlist-card'; playlist: PlaylistSummary }
  | { type: 'artist-song'; song: ArtistSong }
  | { type: 'search-track'; track: Track }
  | { type: 'player-track'; videoId: string; title?: string; artist?: string; artistId?: string; albumBrowseId?: string }

/** Navigate ytmView to a specific video / playlist / browse target. */
export interface YtmNavigateParams {
  videoId?: string
  playlistId?: string
  browseId?: string
  /** Direct URL — when set, load this URL into ytmView instead of constructing one. */
  url?: string
}

// ── Mini Player API (Mini Player BrowserWindow → window.miniAPI) ──────────────

export interface MiniAPI {
  getNowPlaying(): Promise<NowPlaying | null>
  onNowPlayingChanged(callback: (data: NowPlaying) => void): () => void
  player: {
    togglePlay(): void
    next(): void
    previous(): void
    seekTo(seconds: number): void
  }
  close(): void
}

// ── Luna API (Renderer process → window.lunaAPI) ──────────────────────────────

export interface LunaAPI {
  // Window kontrolleri
  minimize(): void
  maximize(): void
  close(): void
  reload(): void
  isMaximized(): Promise<boolean>
  onMaximizeChange(callback: (isMaximized: boolean) => void): () => void

  // Navigation (BrowserView'ı yönlendir)
  navigation: {
    goBack(): void
    goForward(): void
    search(query: string): void
    navigateTo(url: string): void
    playUrl(url: string): void
    playItem(title: string, url: string): void
  }
  onNavigationStateChanged(
    callback: (state: NavigationState) => void,
  ): () => void

  // Now Playing olayları
  onNowPlayingChanged(callback: (data: NowPlaying) => void): () => void
  onPlaybackStateChanged(callback: (isPlaying: boolean) => void): () => void
  getNowPlaying(): Promise<NowPlaying | null>
  /** InnerTube enriched track details: title, artist, albumArt, duration, videoId, artistId, albumBrowseId */
  onPlayerDetails(callback: (details: {
    title: string
    artist: string
    albumArt: string
    duration: number
    videoId: string
    artistId?: string
    albumBrowseId?: string
  }) => void): () => void

  // Player komutları (renderer'dan main'e, main'den ytmView'a)
  player: {
    play(): void
    pause(): void
    togglePlay(): void
    next(): void
    previous(): void
    toggleLike(): void
    toggleShuffle(): void
    toggleRepeat(): void
    seekTo(seconds: number): void
    setVolume(level: number): void
    getVolume(): Promise<number>
  }

  // Queue
  getQueue(): Promise<QueueTrack[]>
  onQueueChanged(callback: (queue: QueueTrack[]) => void): () => void
  skipToQueueIndex(index: number, title?: string, artist?: string): void
  removeFromQueue(index: number): void
  moveQueueItem(fromIndex: number, toIndex: number): void

  // Playlists (DOM fallback)
  getPlaylists(): Promise<PlaylistItem[]>
  onPlaylistsChanged(callback: (playlists: PlaylistItem[]) => void): () => void

  // Home Feed (DOM fallback)
  getHomeFeed(): Promise<HomeFeedSection[]>
  onHomeFeedChanged(callback: (sections: HomeFeedSection[]) => void): () => void

  // Lyrics (DOM fallback)
  getLyrics(): Promise<LyricsLine[]>
  onLyricsChanged(callback: (lines: LyricsLine[]) => void): () => void

  // User Info (DOM fallback)
  getUserInfo(): Promise<UserInfo>

  // Auth
  auth: {
    openLogin(): void
    openLoginExternal(): void
    refresh(): void
    signOut(): void
  }
  onUserInfoChanged(callback: (userInfo: UserInfo) => void): () => void
  onLoginComplete(callback: () => void): () => void

  // Mini Player kontrolü
  miniPlayer: {
    toggle(): void
    onStateChanged(callback: (isOpen: boolean) => void): () => void
  }

  // ─── youtubei.js data layer (PHASE 5.3) ────────────────────────────────────
  /** Direct IPC calls to YouTubeMusicService in the main process. */
  data: {
    getHomeFeed(): Promise<HomeSection[] | { error: string }>
    getExploreFeed(): Promise<HomeSection[] | { error: string }>
    getPlaylists(): Promise<PlaylistSummary[] | { error: string }>
    getPlaylist(id: string): Promise<PlaylistDetail | null>
    /** Fetch album or playlist detail for a home-feed card's browseId. */
    getBrowseDetail(browseId: string): Promise<BrowseDetail | null>
    /** Fetch album detail by browseId (MPRE / MPREb_ / OLAK prefix). */
    getAlbum(browseId: string): Promise<BrowseDetail | null>
    /**
     * Fetch the full library (all sections: playlists, artists, albums, subscriptions).
     * Logs the raw youtubei.js response structure to the main-process console for discovery.
     */
    getLibrary(): Promise<HomeSection[] | { error: string }>
    getSubscribedArtists(): Promise<HomeItem[] | { error: string }>
    getLyrics(videoId: string): Promise<LyricsLine[]>
    search(query: string, filter?: string): Promise<SearchResults | { error: string }>
    getUser(): Promise<YTUserInfo | null>
    getUpNext(videoId: string): Promise<QueueItem[]>
    /** Fetch full artist page by browseId (UC prefix). */
    getArtist(artistId: string): Promise<ArtistDetail | null>
    /** Get artistId + albumBrowseId for a videoId — for context menu navigation. */
    getTrackInfo(videoId: string): Promise<{ artistId: string; albumBrowseId: string } | null>
    /** Add a video to a user playlist. Returns true on success. */
    addToPlaylist(videoId: string, playlistId: string): Promise<boolean>
    /** Remove a video from a user playlist. Returns true on success. */
    removeFromPlaylist(videoId: string, playlistId: string, setVideoId?: string): Promise<boolean>
    /** Create a new playlist. Returns the new playlist ID or null on failure. */
    createPlaylist(title: string, videoIds?: string[]): Promise<string | null>
    /** Delete a user playlist. Returns true on success. */
    deletePlaylist(playlistId: string): Promise<boolean>
    /** Rename a user playlist. Returns true on success. */
    renamePlaylist(playlistId: string, newTitle: string): Promise<boolean>
  }

  /** Navigate ytmView to a specific video / playlist / browse target. */
  ytm: {
    navigate(params: YtmNavigateParams): void
  }

  /** Fires when youtubei.js home feed data is freshly loaded. */
  onYtHomeFeedUpdated(callback: (sections: HomeSection[]) => void): () => void

  /** Fires when youtubei.js library playlists are freshly loaded. */
  onYtPlaylistsUpdated(callback: (playlists: PlaylistSummary[]) => void): () => void

  /** Fires when youtubei.js user info is freshly loaded. */
  onYtUserUpdated(callback: (user: YTUserInfo | null) => void): () => void

  // ─── Settings (Phase 6) ──────────────────────────────────────────────────
  settings: {
    getAll(): Promise<LunaSettings>
    get<K extends keyof LunaSettings>(key: K): Promise<LunaSettings[K]>
    set<K extends keyof LunaSettings>(key: K, value: LunaSettings[K]): Promise<void>
    reset(): Promise<void>
    onChanged(callback: (key: string, value: unknown) => void): () => void
  }

  // ─── Equalizer (Phase 6) ─────────────────────────────────────────────────
  eq: {
    setBands(bands: EQBands): void
    getBands(): Promise<EQBands>
    setEnabled(enabled: boolean): void
    getPresets(): Promise<EQPreset[]>
    savePreset(name: string, bands: EQBands): Promise<number>
    deletePreset(id: number): Promise<void>
  }

  // ─── Sound Enhancement (Audio Revision) ──────────────────────────────────
  audio: {
    setPreamp(gain: number): void
    setBassBoost(enabled: boolean, gain?: number): void
    setLoudnessNorm(mode: LoudnessNormMode): void
    setStereoWidening(enabled: boolean, amount?: number): void
    setCrossfeed(enabled: boolean, amount?: number): void
    setHaasEffect(enabled: boolean, delayMs?: number): void
    setCrossfade(enabled: boolean, duration?: number): void
    getState(): Promise<SoundEnhancement>
    getQuality(): Promise<AudioQualityInfo | null>
    onQualityChanged(callback: (info: AudioQualityInfo) => void): () => void
  }

  // ─── FLAC / Local Playback ──────────────────────────────────────────────
  flac: {
    playFile(filePath: string): Promise<boolean>
  }
}

// ── IPC Kanal İsimleri ────────────────────────────────────────────────────────

export const IPC_CHANNELS = {
  // Window
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_RELOAD: 'window:reload',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_MAXIMIZE_CHANGED: 'window:maximize-changed',

  // Navigation
  NAV_GO_BACK: 'navigation:go-back',
  NAV_GO_FORWARD: 'navigation:go-forward',
  NAV_SEARCH: 'navigation:search',
  NAV_NAVIGATE_TO: 'navigation:navigate-to',
  NAV_STATE_CHANGED: 'navigation:state-changed',

  // Now Playing (YTM preload → main → renderer)
  NOW_PLAYING_CHANGED: 'now-playing:changed',
  NOW_PLAYING_UPDATE: 'now-playing:update',
  PLAYBACK_STATE_CHANGED: 'playback:state-changed',
  PLAYBACK_UPDATE: 'playback:update',
  VOLUME_CHANGED: 'volume:changed',

  // Player komutları
  PLAYER_COMMAND: 'player:command',
  PLAYER_GET_NOW_PLAYING: 'player:get-now-playing',
  PLAYER_GET_VOLUME: 'player:get-volume',

  // Queue
  QUEUE_CHANGED: 'queue:changed',
  QUEUE_UPDATE: 'queue:update',
  QUEUE_GET: 'queue:get',
  QUEUE_SKIP_TO: 'queue:skip-to',
  QUEUE_REMOVE: 'queue:remove',
  QUEUE_MOVE: 'queue:move',

  // Playlists (DOM fallback)
  PLAYLISTS_CHANGED: 'playlists:changed',
  PLAYLISTS_UPDATE: 'playlists:update',
  PLAYLISTS_GET: 'playlists:get',

  // Home Feed (DOM fallback)
  HOME_FEED_CHANGED: 'home-feed:changed',
  HOME_FEED_UPDATE: 'home-feed:update',
  HOME_FEED_GET: 'home-feed:get',

  // Lyrics (DOM fallback)
  LYRICS_CHANGED: 'lyrics:changed',
  LYRICS_UPDATE: 'lyrics:update',
  LYRICS_GET: 'lyrics:get',

  // User Info (DOM fallback)
  USER_INFO_GET: 'user-info:get',
  USER_INFO_CHANGED: 'user-info:changed',
  USER_INFO_UPDATE: 'user-info:update',

  // Auth
  AUTH_OPEN_LOGIN: 'auth:open-login',
  AUTH_REFRESH: 'auth:refresh',
  AUTH_LOGIN_COMPLETE: 'auth:login-complete',

  // Mini Player
  MINI_PLAYER_TOGGLE: 'mini-player:toggle',
  MINI_PLAYER_CLOSE: 'mini-player:close',
  MINI_PLAYER_STATE: 'mini-player:state',

  // ── youtubei.js data layer (PHASE 5.3) ──────────────────────────────────────
  YT_DATA_HOME_FEED: 'yt-data:home-feed',
  YT_DATA_PLAYLISTS: 'yt-data:playlists',
  YT_DATA_PLAYLIST: 'yt-data:playlist',
  YT_DATA_LYRICS: 'yt-data:lyrics',
  YT_DATA_SEARCH: 'yt-data:search',
  YT_DATA_USER: 'yt-data:user',
  YT_DATA_UP_NEXT: 'yt-data:up-next',
  YT_DATA_BROWSE_DETAIL: 'yt-data:browse-detail',
  YT_DATA_ARTIST: 'yt-data:artist',
  YT_DATA_HOME_FEED_UPDATED: 'yt-data:home-feed-updated',
  YT_DATA_PLAYLISTS_UPDATED: 'yt-data:playlists-updated',
  YT_DATA_USER_UPDATED: 'yt-data:user-updated',
  YTM_NAVIGATE: 'ytm:navigate',

  // ── Settings (Phase 6) ─────────────────────────────────────────────────────
  SETTINGS_GET_ALL: 'settings:get-all',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_RESET: 'settings:reset',
  SETTINGS_CHANGED: 'settings:changed',

  // ── Equalizer (Phase 6) ────────────────────────────────────────────────────
  EQ_SET_BANDS: 'eq:set-bands',
  EQ_GET_BANDS: 'eq:get-bands',
  EQ_SET_ENABLED: 'eq:set-enabled',
  EQ_GET_PRESETS: 'eq:get-presets',
  EQ_SAVE_PRESET: 'eq:save-preset',
  EQ_DELETE_PRESET: 'eq:delete-preset',

  // ── Audio Enhancement (Phase 6 → Audio Revision) ───────────────────────────
  AUDIO_SET_BASS_BOOST: 'audio:set-bass-boost',
  AUDIO_SET_LOUDNESS_NORM: 'audio:set-loudness-norm',
  AUDIO_SET_PREAMP: 'audio:set-preamp',
  AUDIO_SET_CROSSFEED: 'audio:set-crossfeed',
  AUDIO_SET_HAAS: 'audio:set-haas',
  AUDIO_SET_CROSSFADE: 'audio:set-crossfade',
  AUDIO_SET_STEREO_WIDENING: 'audio:set-stereo-widening',
  AUDIO_GET_STATE: 'audio:get-state',
  AUDIO_GET_QUALITY: 'audio:get-quality',
  AUDIO_QUALITY_UPDATE: 'audio:quality-update',

  // ── FLAC / Local Playback ─────────────────────────────────────────────────
  FLAC_PLAY: 'flac:play',
} as const

// ── Equalizer & Audio ─────────────────────────────────────────────────────────

/** 10-band parametric EQ — ISO 31-band subset. Each value: -12 ~ +12 dB */
export interface EQBands {
  hz31: number
  hz63: number
  hz125: number
  hz250: number
  hz500: number
  hz1000: number
  hz2000: number
  hz4000: number
  hz8000: number
  hz16000: number
}

export const FLAT_EQ: EQBands = {
  hz31: 0, hz63: 0, hz125: 0, hz250: 0, hz500: 0,
  hz1000: 0, hz2000: 0, hz4000: 0, hz8000: 0, hz16000: 0,
}

/** Legacy 5-band EQ — used only for migration from old DB */
export interface EQBands5 {
  hz60: number
  hz230: number
  hz910: number
  hz4000: number
  hz14000: number
}

export interface EQPreset {
  id: number
  name: string
  bands: EQBands
  isDefault: boolean
}

export type LoudnessNormMode = 'off' | 'gentle' | 'aggressive'

export interface SoundEnhancement {
  // Preamp — applied before EQ to prevent clipping
  preampGain: number              // -12 ~ +6 dB, default 0

  // Bass Boost
  bassBoost: boolean
  bassBoostGain: number           // 0-12 dB, default 6

  // Loudness Normalization — 3-mode
  loudnessNorm: LoudnessNormMode  // 'off' | 'gentle' | 'aggressive'

  // Stereo Widening (mid/side + frequency-dependent)
  stereoWidening: boolean
  stereoWideningAmount: number    // 0-100, default 50

  // Crossfeed — reduces in-head feel on headphones
  crossfeedEnabled: boolean       // default false
  crossfeedAmount: number         // 0-100, default 30

  // Haas Effect — sub-ms delay for natural width perception
  haasEffectEnabled: boolean      // default false
  haasDelayMs: number             // 0.1-0.7 ms, default 0.3

  // Crossfade — fade-out/fade-in between tracks
  crossfadeEnabled: boolean       // default false
  crossfadeDuration: number       // 1-12 seconds, default 5
}

/** Audio quality information — extracted from AudioContext + InnerTube */
export interface AudioQualityInfo {
  codec: string              // 'opus', 'aac', 'vorbis', 'flac', 'unknown'
  bitrate: number            // kbps (0 if unknown)
  sampleRate: number         // Hz (e.g. 44100, 48000)
  channelCount: number       // 2 = stereo, 1 = mono
  quality: 'low' | 'normal' | 'high' | 'lossless'
}

// ── Uygulama Ayarları ─────────────────────────────────────────────────────────

export interface LunaSettings {
  general: {
    startWithWindows: boolean
    startMinimized: boolean
    closeToTray: boolean
    language: 'tr' | 'en'
  }
  appearance: {
    theme: 'dark'
    accentColor: string
    dynamicColors: boolean
    customCSS: string
  }
  playback: {
    notifications: boolean
    notificationStyle: 'native' | 'custom'
    eqEnabled: boolean
    eqPresetId: number | null
    eqCustomBands: EQBands
    soundEnhancement: SoundEnhancement
    /** Legacy 5-band data — only present during migration, then removed */
    _legacyEQBands?: EQBands5
  }
  shortcuts: Record<string, string>
  window: {
    width: number
    height: number
    x: number | null
    y: number | null
    isMaximized: boolean
  }
}

export const DEFAULT_SETTINGS: LunaSettings = {
  general: {
    startWithWindows: false,
    startMinimized: false,
    closeToTray: false,
    language: 'en',
  },
  appearance: {
    theme: 'dark',
    accentColor: '#7B68EE',
    dynamicColors: true,
    customCSS: '',
  },
  playback: {
    notifications: true,
    notificationStyle: 'native',
    eqEnabled: false,
    eqPresetId: null,
    eqCustomBands: {
      hz31: 0, hz63: 0, hz125: 0, hz250: 0, hz500: 0,
      hz1000: 0, hz2000: 0, hz4000: 0, hz8000: 0, hz16000: 0,
    },
    soundEnhancement: {
      preampGain: 0,
      bassBoost: false,
      bassBoostGain: 6,
      loudnessNorm: 'off',
      stereoWidening: false,
      stereoWideningAmount: 50,
      crossfeedEnabled: false,
      crossfeedAmount: 30,
      haasEffectEnabled: false,
      haasDelayMs: 0.3,
      crossfadeEnabled: false,
      crossfadeDuration: 5,
    },
  },
  shortcuts: {
    togglePlay: 'MediaPlayPause',
    next: 'MediaNextTrack',
    previous: 'MediaPreviousTrack',
    stop: 'MediaStop',
    miniPlayer: 'Ctrl+M',
  },
  window: {
    width: 1280,
    height: 800,
    x: null,
    y: null,
    isMaximized: false,
  },
}

// ── Global Window Tipleri ─────────────────────────────────────────────────────

declare global {
  interface Window {
    lunaAPI: LunaAPI   // Ana BrowserWindow renderer'ı
    miniAPI: MiniAPI   // Mini Player BrowserWindow renderer'ı
  }
}
