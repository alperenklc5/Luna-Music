import React, { useEffect, useState, useCallback, useMemo, useRef, lazy, Suspense } from 'react'
import TitleBar from './components/TitleBar/TitleBar'
import Sidebar from './components/Sidebar/Sidebar'
import MainContent, { type MainContentHandle } from './components/MainContent/MainContent'
import PlayerBar from './components/PlayerBar/PlayerBar'
import QueuePanel from './components/QueuePanel/QueuePanel'
import LyricsPanel from './components/LyricsPanel/LyricsPanel'
import ContextMenu, { CTX_ICONS, type ContextMenuItem } from './components/ContextMenu/ContextMenu'
import Toast, { type ToastData } from './components/Toast/Toast'
import LoginScreen from './components/LoginScreen/LoginScreen'
import { useDynamicColor } from './hooks/useDynamicColor'
import type { NowPlaying, ViewType, PlaylistDetail, SearchResults, ContextMenuSource } from '@shared/types'

// Lazy load heavy components that are not immediately visible
const NowPlayingFS = lazy(() => import('./components/NowPlayingFS/NowPlayingFS'))
const Settings = lazy(() => import('./components/Settings/Settings'))

const App: React.FC = () => {
  const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null)
  const [activeView, setActiveView] = useState<ViewType>('home')
  const [currentPlaylist, setCurrentPlaylist] = useState<PlaylistDetail | null>(null)
  const currentPlaylistRef = useRef<PlaylistDetail | null>(null)
  currentPlaylistRef.current = currentPlaylist
  const [isPlaylistLoading, setIsPlaylistLoading] = useState(false)
  const [isQueueOpen, setQueueOpen] = useState(false)
  const [isLyricsOpen, setLyricsOpen] = useState(false)
  const [isNowPlayingFSOpen, setNowPlayingFSOpen] = useState(false)
  const [isSidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [isSettingsOpen, setSettingsOpen] = useState(false)
  const [playlistRefreshKey, setPlaylistRefreshKey] = useState(0)

  // ── Login state ─────────────────────────────────────────────────────────────
  // null = checking, false = show login, true = show app
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null)
  const [isLoginExiting, setIsLoginExiting] = useState(false)

  // ── Context menu state ──────────────────────────────────────────────────────
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)
  const closeCtxMenu = useCallback(() => setCtxMenu(null), [])

  // ── Rename / Delete dialog state ─────────────────────────────────────────────
  const [renameDialog, setRenameDialog] = useState<{ playlistId: string; currentName: string } | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<{ playlistId: string; name: string } | null>(null)

  // ── Toast state ─────────────────────────────────────────────────────────────
  const [toasts, setToasts] = useState<ToastData[]>([])
  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now()
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3000)
  }, [])

  // ── Search state ────────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const firstSearchLogRef = useRef(true)
  const mainContentRef = useRef<MainContentHandle>(null)

  const palette = useDynamicColor(nowPlaying?.albumArt)

  useEffect(() => {
    if (!window.lunaAPI) return

    window.lunaAPI.getNowPlaying().then((np) => {
      if (np) setNowPlaying(np)
    })

    // The tick timer in preload-ytm sends full NowPlaying snapshots every second
    // including currentTime and duration from the video element (ground truth).
    // When videoId changes, reset currentTime to 0 to prevent stale progress
    // from the previous track persisting during the transition.
    //
    // NOTE: currentTime MUST always flow through — LyricsPanel's wall-clock
    // interpolation depends on receiving every tick to stay in sync.
    const cleanupNp = window.lunaAPI.onNowPlayingChanged((np) => {
      setNowPlaying((prev) => {
        if (!prev) return np
        const trackChanged = np.videoId && prev.videoId && np.videoId !== prev.videoId
        if (trackChanged) {
          // New track — fully reset progress state
          return { ...np, currentTime: 0, duration: np.duration || 0 }
        }
        // Clamp currentTime to duration to prevent progress > 100%
        if (np.duration > 0 && np.currentTime > np.duration) {
          return { ...np, currentTime: np.duration }
        }
        return np
      })
    })

    // InnerTube player endpoint gives cleaner title/artist/art/videoId data.
    // Merge it into nowPlaying when received, preserving playback state from DOM.
    // IMPORTANT: Do NOT override duration here — the video element's duration
    // (sent by the tick timer) is the ground truth for progress calculation.
    // InnerTube's duration (from lengthSeconds) can differ from the actual stream.
    const cleanupDetails = window.lunaAPI.onPlayerDetails((details) => {
      setNowPlaying((prev) => {
        if (!prev) {
          return {
            title: details.title,
            artist: details.artist,
            albumArt: details.albumArt,
            duration: details.duration,
            videoId: details.videoId,
            artistId: details.artistId,
            albumBrowseId: details.albumBrowseId,
            album: '',
            currentTime: 0,
            isPlaying: false,
            isLiked: false,
            repeatMode: 'none',
            isShuffled: false,
            volume: 100,
          }
        }
        // When videoId changes, this is a new track — reset currentTime and duration
        const trackChanged = details.videoId && details.videoId !== prev.videoId
        return {
          ...prev,
          title: details.title || prev.title,
          artist: details.artist || prev.artist,
          albumArt: details.albumArt || prev.albumArt,
          // On track change, accept InnerTube's duration as initial value.
          // Otherwise keep current duration (comes from YTM slider via tick timer).
          duration: trackChanged
            ? (details.duration > 0 ? details.duration : 0)
            : (prev.duration > 0 ? prev.duration : (details.duration > 0 ? details.duration : prev.duration)),
          videoId: details.videoId || prev.videoId,
          // CRITICAL: When the track changes, clear stale artistId/albumBrowseId
          // from the previous track. The first InnerTube player response doesn't
          // include these fields, so `||` would carry over the old track's IDs
          // (e.g. clicking "Circus Maximus" would open the "Astroworld" album).
          // The correct values arrive later via getTrackInfo or DOM snapshot.
          artistId: trackChanged
            ? (details.artistId || '')
            : (details.artistId || prev.artistId),
          albumBrowseId: trackChanged
            ? (details.albumBrowseId || '')
            : (details.albumBrowseId || prev.albumBrowseId),
          ...(trackChanged ? { currentTime: 0 } : {}),
        }
      })
    })

    return () => {
      cleanupNp()
      cleanupDetails()
    }
  }, [])

  // ── Login detection ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!window.lunaAPI) { setIsLoggedIn(true); return }

    // Check if user is logged in on mount
    const checkLogin = async () => {
      try {
        // Check localStorage first for fast render
        const cached = localStorage.getItem('luna_user_info')
        if (cached) {
          const parsed = JSON.parse(cached)
          if (parsed?.name) { setIsLoggedIn(true); return }
        }
        // Fall back to API check
        const user = await window.lunaAPI.data.getUser()
        setIsLoggedIn(!!user?.name)
      } catch {
        setIsLoggedIn(false)
      }
    }
    checkLogin()

    // Listen for login complete
    const cleanupLogin = window.lunaAPI.onLoginComplete(() => {
      setIsLoginExiting(true)
      setTimeout(() => {
        setIsLoggedIn(true)
        setIsLoginExiting(false)
      }, 500)
    })

    // Listen for user info changes (sign-out detection)
    const cleanupUserUpdate = window.lunaAPI.onYtUserUpdated((user: unknown) => {
      if (!user) setIsLoggedIn(false)
    })

    return () => {
      cleanupLogin()
      cleanupUserUpdate()
    }
  }, [])

  const handleSignIn = useCallback(() => {
    window.lunaAPI?.auth.openLogin()
  }, [])

  const handleSignInExternal = useCallback(() => {
    window.lunaAPI?.auth.openLoginExternal()
  }, [])

  // ── Favorites: auto-add to "Favorites" playlist on like ──────────────────
  // Spotify-style: when isLiked flips false→true, ensure the track is in
  // a user playlist called "Favorites" (created automatically on first like).

  const prevIsLikedRef = useRef<boolean>(false)
  const favPlaylistIdRef = useRef<string | null>(null)
  const favLookupDone = useRef(false)
  const favInFlightRef = useRef(false)

  useEffect(() => {
    const wasLiked = prevIsLikedRef.current
    const isLiked = nowPlaying?.isLiked ?? false
    const videoId = nowPlaying?.videoId
    prevIsLikedRef.current = isLiked

    // Only act on false → true transition with a valid videoId
    if (!isLiked || wasLiked || !videoId) return

    const addToFavorites = async (): Promise<void> => {
      if (!window.lunaAPI) return
      if (favInFlightRef.current) return
      favInFlightRef.current = true

      try {
        // Look up the Favorites playlist ID once per session
        if (!favLookupDone.current) {
          try {
            const playlists = await window.lunaAPI.data.getPlaylists()
            if (Array.isArray(playlists)) {
              const fav = playlists.find(
                (p) => p.name.toLowerCase() === 'favorites' || p.name.toLowerCase() === 'beğenilenler'
              )
              if (fav) favPlaylistIdRef.current = fav.id
            }
            favLookupDone.current = true
          } catch { /* ignore — retry next time */ }
        }

        // If no Favorites playlist exists yet, create one
        if (!favPlaylistIdRef.current) {
          try {
            const newId = await window.lunaAPI.data.createPlaylist('Favorites', [videoId])
            if (newId) {
              favPlaylistIdRef.current = newId
              showToast('Created "Favorites" playlist')
              setPlaylistRefreshKey(k => k + 1)
            }
            return // createPlaylist already added the first track
          } catch {
            return
          }
        }

        // Add to existing Favorites playlist
        try {
          await window.lunaAPI.data.addToPlaylist(videoId, favPlaylistIdRef.current)
        } catch { /* silent */ }
      } finally {
        favInFlightRef.current = false
      }
    }

    addToFavorites()
  }, [nowPlaying?.isLiked, nowPlaying?.videoId, showToast])

  const handleNavigate = useCallback((view: ViewType) => {
    setActiveView(view)
  }, [])

  // Called immediately when the user clicks a playlist — clears stale data and
  // shows the skeleton while getPlaylist() is in-flight.
  const handlePlaylistLoadStart = useCallback(() => {
    setCurrentPlaylist(null)
    setIsPlaylistLoading(true)
  }, [])

  // Called when getPlaylist() resolves successfully.
  const handlePlaylistSelect = useCallback((playlist: PlaylistDetail) => {
    setCurrentPlaylist(playlist)
    setIsPlaylistLoading(false)
  }, [])

  // Called by MainContent when a home-feed browse card is opened, so that
  // any sidebar-driven playlist state is cleared and doesn't conflict.
  const handleClearDetail = useCallback(() => {
    setCurrentPlaylist(null)
    setIsPlaylistLoading(false)
  }, [])

  // ── Search ──────────────────────────────────────────────────────────────────
  const handleSearch = useCallback(async (query: string) => {
    const q = query.trim()
    if (!q) return

    setSearchQuery(q)
    setIsSearching(true)
    setSearchResults(null)
    setActiveView('search')

    try {
      const result = await window.lunaAPI?.data.search(q)
      if (!result) {
        setSearchResults({ songs: [], albums: [], playlists: [], artists: [] })
        return
      }
      if ('error' in result) {
        console.error('[Search] API error:', result.error)
        setSearchResults({ songs: [], albums: [], playlists: [], artists: [] })
        return
      }

      // Log raw structure on first search for discovery
      if (firstSearchLogRef.current) {
        firstSearchLogRef.current = false
        console.log('[Search] First search response structure:', {
          query: q,
          songs: result.songs.length,
          albums: result.albums.length,
          playlists: result.playlists.length,
          artists: result.artists.length,
          firstSong: result.songs[0] ?? null,
          firstAlbum: result.albums[0] ?? null,
          firstPlaylist: result.playlists[0] ?? null,
          firstArtist: result.artists[0] ?? null,
        })
      }

      setSearchResults(result)
    } catch (e) {
      console.error('[Search] failed:', e)
      setSearchResults({ songs: [], albums: [], playlists: [], artists: [] })
    } finally {
      setIsSearching(false)
    }
  }, [])

  const handleToggleQueue = useCallback(() => {
    setQueueOpen((prev) => {
      if (!prev) setLyricsOpen(false)
      return !prev
    })
  }, [])

  const handleToggleLyrics = useCallback(() => {
    setLyricsOpen((prev) => {
      if (!prev) setQueueOpen(false)
      return !prev
    })
  }, [])

  const handleOpenSignIn = useCallback(() => {
    window.lunaAPI?.auth.openLogin()
  }, [])

  // ── Context Menu ────────────────────────────────────────────────────────────

  // Navigate to artist: prefer known ID, otherwise fetch via getTrackInfo, then search fallback.
  const navigateToArtist = useCallback(async (videoId: string, knownArtistId?: string, artistName?: string) => {
    if (knownArtistId) { mainContentRef.current?.openArtistById(knownArtistId); return }
    try {
      const info = await window.lunaAPI?.data.getTrackInfo(videoId)
      if (info?.artistId) { mainContentRef.current?.openArtistById(info.artistId); return }
    } catch { /* ignore */ }
    if (!artistName) return
    try {
      const results = await window.lunaAPI?.data.search(artistName)
      if (!results || 'error' in results) return
      const first = results.artists?.[0]
      if (first?.browseId?.startsWith('UC')) mainContentRef.current?.openArtistById(first.browseId)
    } catch { /* ignore */ }
  }, [])

  // Navigate to album: prefer known browseId → getTrackInfo → search fallback
  const navigateToAlbum = useCallback(async (videoId: string, knownAlbumBrowseId?: string) => {
    if (knownAlbumBrowseId) { mainContentRef.current?.openAlbumById(knownAlbumBrowseId); return }
    try {
      const info = await window.lunaAPI?.data.getTrackInfo(videoId)
      if (info?.albumBrowseId) { mainContentRef.current?.openAlbumById(info.albumBrowseId); return }
      // Fallback: search "title artist" and navigate to first album result
      if (info?.title && info?.artist) {
        const results = await window.lunaAPI?.data.search(`${info.title} ${info.artist}`)
        const first = results?.albums?.[0]
        const browseId = first?.browseId ?? ''
        if (browseId.startsWith('MPRE') || browseId.startsWith('OLAK')) {
          mainContentRef.current?.openAlbumById(browseId)
        }
      }
    } catch { /* ignore */ }
  }, [])

  const handleContextMenu = useCallback((e: React.MouseEvent, source: ContextMenuSource) => {
    e.preventDefault()

    let items: ContextMenuItem[] = []

    if (source.type === 'card') {
      const { item } = source
      const hasVideo = !!item.videoId
      const isArtist = item.browseId?.startsWith('UC')
      const isAlbum = item.browseId?.startsWith('MPRE') || item.browseId?.startsWith('OLAK')
      const isPlaylist = item.browseId?.startsWith('VL') || item.browseId?.startsWith('PL')

      if (hasVideo) {
        items.push({ label: 'Play', icon: CTX_ICONS.play, onClick: () => window.lunaAPI?.ytm.navigate({ videoId: item.videoId, playlistId: item.playlistId }) })
      }
      if (isArtist && item.browseId) {
        items.push({ label: 'Open Artist', icon: CTX_ICONS.artist, onClick: () => mainContentRef.current?.openArtistById(item.browseId!) })
      }
      if ((isAlbum || isPlaylist) && item.browseId) {
        const label = isAlbum ? 'Open Album' : 'Open Playlist'
        const icon = isAlbum ? CTX_ICONS.album : CTX_ICONS.music
        items.push({ label, icon, onClick: () => mainContentRef.current?.openAlbumById(item.browseId!) })
      }
      if (hasVideo && item.videoId) {
        items.push({ separator: true })
        items.push({ label: 'Add to Playlist', icon: CTX_ICONS.addPlaylist, hasSubmenu: true, submenuVideoId: item.videoId, submenuTrackTitle: item.title })
      }

    } else if (source.type === 'browse-track' || source.type === 'playlist-track' || source.type === 'search-track') {
      const track = source.track

      items.push({ label: 'Play', icon: CTX_ICONS.play, onClick: () => window.lunaAPI?.ytm.navigate({ videoId: track.videoId }) })
      items.push({ separator: true })
      if (track.artist) {
        items.push({ label: 'Go to Artist', icon: CTX_ICONS.artist, onClick: () => navigateToArtist(track.videoId, undefined, track.artist) })
      }
      items.push({ label: 'Go to Album', icon: CTX_ICONS.album, onClick: () => navigateToAlbum(track.videoId) })
      items.push({ separator: true })
      items.push({ label: 'Add to Playlist', icon: CTX_ICONS.addPlaylist, hasSubmenu: true, submenuVideoId: track.videoId, submenuTrackTitle: track.title })
      if (source.type === 'browse-track' && source.browseType === 'playlist') {
        items.push({ separator: true })
        items.push({
          label: 'Remove from Playlist',
          icon: CTX_ICONS.remove,
          danger: true,
          onClick: async () => {
            const ok = await window.lunaAPI?.data.removeFromPlaylist(track.videoId, source.browseId, track.setVideoId)
            const pl = currentPlaylistRef.current
            if (ok && pl) {
              setCurrentPlaylist({
                ...pl,
                tracks: pl.tracks.filter(t => t.videoId !== track.videoId),
              })
              showToast(`"${track.title}" playlistten kaldırıldı`)
              const refreshed = await window.lunaAPI?.data.getPlaylist(pl.id)
              if (refreshed) setCurrentPlaylist(refreshed)
            } else if (!ok) {
              showToast(`"${track.title}" kaldırılamadı`)
            }
          },
        })
      }
      if (source.type === 'playlist-track') {
        items.push({ separator: true })
        items.push({
          label: 'Remove from Playlist',
          icon: CTX_ICONS.remove,
          danger: true,
          onClick: async () => {
            const ok = await window.lunaAPI?.data.removeFromPlaylist(track.videoId, source.playlistId, track.setVideoId)
            const pl = currentPlaylistRef.current
            if (ok && pl) {
              setCurrentPlaylist({
                ...pl,
                tracks: pl.tracks.filter(t => t.videoId !== track.videoId),
              })
              showToast(`"${track.title}" playlistten kaldırıldı`)
              const refreshed = await window.lunaAPI?.data.getPlaylist(pl.id)
              if (refreshed) setCurrentPlaylist(refreshed)
            } else if (!ok) {
              showToast(`"${track.title}" kaldırılamadı`)
            }
          },
        })
      }

    } else if (source.type === 'playlist-card') {
      const { playlist } = source
      items.push({
        label: 'Open Playlist',
        icon: CTX_ICONS.music,
        onClick: () => mainContentRef.current?.openAlbumById(playlist.id),
      })
      items.push({ separator: true })
      items.push({
        label: 'Rename Playlist',
        icon: CTX_ICONS.edit,
        onClick: () => setRenameDialog({ playlistId: playlist.id, currentName: playlist.name }),
      })
      items.push({
        label: 'Delete Playlist',
        icon: CTX_ICONS.remove,
        danger: true,
        onClick: () => setDeleteDialog({ playlistId: playlist.id, name: playlist.name }),
      })

    } else if (source.type === 'artist-song') {
      const { song } = source
      items.push({ label: 'Play', icon: CTX_ICONS.play, onClick: () => window.lunaAPI?.ytm.navigate({ videoId: song.videoId }) })
      items.push({ separator: true })
      if (song.artist) {
        items.push({ label: 'Go to Artist', icon: CTX_ICONS.artist, onClick: () => navigateToArtist(song.videoId, undefined, song.artist) })
      }
      items.push({ label: 'Go to Album', icon: CTX_ICONS.album, onClick: () => navigateToAlbum(song.videoId) })
      items.push({ separator: true })
      items.push({ label: 'Add to Playlist', icon: CTX_ICONS.addPlaylist, hasSubmenu: true, submenuVideoId: song.videoId, submenuTrackTitle: song.title })

    } else if (source.type === 'player-track') {
      const { videoId, artist, artistId, albumBrowseId } = source
      if (artist || artistId) {
        items.push({ label: 'Go to Artist', icon: CTX_ICONS.artist, onClick: () => navigateToArtist(videoId, artistId, artist) })
      }
      items.push({ label: 'Go to Album', icon: CTX_ICONS.album, onClick: () => navigateToAlbum(videoId, albumBrowseId) })
      if (videoId) {
        items.push({ separator: true })
        items.push({ label: 'Add to Playlist', icon: CTX_ICONS.addPlaylist, hasSubmenu: true, submenuVideoId: videoId, submenuTrackTitle: source.title })
      }
    }

    if (items.length === 0) return
    setCtxMenu({ x: e.clientX, y: e.clientY, items })
  }, [navigateToArtist, navigateToAlbum])

  const handleOpenNowPlayingFS = useCallback(() => {
    if (nowPlaying?.albumArt) {
      setNowPlayingFSOpen(true)
    }
  }, [nowPlaying?.albumArt])

  const handleCloseNowPlayingFS = useCallback(() => {
    setNowPlayingFSOpen(false)
  }, [])

  // Build ambient gradient style from palette
  const hasTrack = !!nowPlaying?.albumArt
  const ambientStyle = useMemo(() => {
    if (hasTrack && palette.vibrantRgb) {
      const [vr, vg, vb] = palette.vibrantRgb
      const [dr, dg, db] = palette.darkMutedRgb ?? [vr, vg, vb]
      return {
        background: [
          `radial-gradient(ellipse 800px 400px at 20% 0%, rgba(${vr}, ${vg}, ${vb}, 0.20), transparent 60%)`,
          `radial-gradient(ellipse 600px 500px at 80% 100%, rgba(${dr}, ${dg}, ${db}, 0.40), transparent 55%)`,
        ].join(', '),
      }
    }
    return {
      background: [
        'radial-gradient(ellipse 800px 400px at 20% 0%, rgba(124, 92, 255, 0.08), transparent 60%)',
        'radial-gradient(ellipse 600px 500px at 80% 100%, rgba(124, 92, 255, 0.05), transparent 55%)',
      ].join(', '),
    }
  }, [hasTrack, palette.vibrantRgb, palette.darkMutedRgb])

  const dynamicColor = palette.vibrant

  // ── Login screen guard ────────────────────────────────────────────────────
  if (isLoggedIn === null) {
    // Still checking — render nothing (or minimal loading)
    return <div className="luna-app" style={{ background: '#0a0a12' }} />
  }

  if (isLoggedIn === false) {
    return (
      <LoginScreen
        onSignIn={handleSignIn}
        onSignInExternal={handleSignInExternal}
      />
    )
  }

  return (
    <div className={`luna-app${nowPlaying?.isPlaying ? ' luna-app--playing' : ''}`}>
      {/* Login exit overlay (fade-out animation) */}
      {isLoginExiting && (
        <LoginScreen
          onSignIn={handleSignIn}
          onSignInExternal={handleSignInExternal}
          isExiting
        />
      )}

      {/* Title Bar */}
      <TitleBar
        onSearch={handleSearch}
        onToggleSidebar={() => setSidebarCollapsed(prev => !prev)}
        isOnDetailView={activeView === 'detail'}
        onDetailBack={() => mainContentRef.current?.goBack()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main body */}
      <div className="luna-body">
        <Sidebar
          activeView={activeView}
          onNavigate={handleNavigate}
          onOpenSignIn={handleOpenSignIn}
          onPlaylistSelect={handlePlaylistSelect}
          onPlaylistLoadStart={handlePlaylistLoadStart}
          isCollapsed={isSidebarCollapsed}
          refreshKey={playlistRefreshKey}
        />

        <div className="luna-content-area">
          <div
            className="luna-ambient-gradient"
            style={ambientStyle}
          />

          <MainContent
            ref={mainContentRef}
            activeView={activeView}
            nowPlaying={nowPlaying}
            currentPlaylist={currentPlaylist}
            isPlaylistLoading={isPlaylistLoading}
            onNavigate={handleNavigate}
            onClearDetail={handleClearDetail}
            searchQuery={searchQuery}
            searchResults={searchResults}
            isSearching={isSearching}
            onContextMenu={handleContextMenu}
          />

          <QueuePanel isOpen={isQueueOpen} />
          <LyricsPanel isOpen={isLyricsOpen} videoId={nowPlaying?.videoId} title={nowPlaying?.title} artist={nowPlaying?.artist} currentTime={nowPlaying?.currentTime ?? 0} duration={nowPlaying?.duration ?? 0} isPlaying={nowPlaying?.isPlaying ?? false} dominantColor={palette.darkMutedRgb ?? palette.vibrantRgb} />
        </div>
      </div>

      {/* Player Bar */}
      <PlayerBar
        nowPlaying={nowPlaying}
        isQueueOpen={isQueueOpen}
        isLyricsOpen={isLyricsOpen}
        onToggleQueue={handleToggleQueue}
        onToggleLyrics={handleToggleLyrics}
        dynamicColor={dynamicColor}
        onOpenNowPlayingFS={handleOpenNowPlayingFS}
        onTrackContextMenu={(e) => {
          if (!nowPlaying) return
          handleContextMenu(e, {
            type: 'player-track',
            videoId: nowPlaying.videoId ?? '',
            title: nowPlaying.title,
            artist: nowPlaying.artist,
            artistId: nowPlaying.artistId,
            albumBrowseId: nowPlaying.albumBrowseId,
          })
        }}
        onArtistClick={async () => {
          const np = nowPlaying
          if (!np?.artist) return
          // Fast path: artistId already extracted from InnerTube
          if (np.artistId) {
            mainContentRef.current?.openArtistById(np.artistId)
            return
          }
          // Fallback: search by artist name and take first artist result
          try {
            const results = await window.lunaAPI?.data.search(np.artist)
            if (!results || 'error' in results) return
            const first = results.artists?.[0]
            if (first?.browseId?.startsWith('UC')) {
              mainContentRef.current?.openArtistById(first.browseId)
            }
          } catch (e) {
            console.error('[PlayerBar] artist search fallback failed', e)
          }
        }}
        onAlbumClick={async () => {
          const np = nowPlaying
          if (!np?.title) return
          // Fast path: albumBrowseId already extracted
          if (np.albumBrowseId) {
            mainContentRef.current?.openAlbumById(np.albumBrowseId)
            return
          }
          // Fallback: search by "album artist" or "title artist" and take first album result
          try {
            const query = np.album ? `${np.album} ${np.artist}` : `${np.title} ${np.artist}`
            const results = await window.lunaAPI?.data.search(query)
            if (!results || 'error' in results) return
            const first = results.albums?.[0]
            const browseId = first?.browseId ?? ''
            if (browseId.startsWith('MPRE') || browseId.startsWith('OLAK')) {
              mainContentRef.current?.openAlbumById(browseId)
            }
          } catch (e) {
            console.error('[PlayerBar] album search fallback failed', e)
          }
        }}
      />

      {/* Settings Modal — lazy loaded, only rendered when open */}
      {isSettingsOpen && (
        <Suspense fallback={null}>
          <Settings isOpen={isSettingsOpen} onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}

      {/* Full-Screen Now Playing — lazy loaded, overlays everything when open */}
      {isNowPlayingFSOpen && (
        <Suspense fallback={null}>
          <NowPlayingFS
            isOpen={isNowPlayingFSOpen}
            nowPlaying={nowPlaying}
            onClose={handleCloseNowPlayingFS}
            palette={palette}
            onGoToArtist={(videoId, artistId, artistName) => navigateToArtist(videoId, artistId, artistName)}
            onGoToAlbum={(videoId, albumBrowseId) => navigateToAlbum(videoId, albumBrowseId)}
            onAddToPlaylistSuccess={(trackTitle, playlistName) => {
              const label = trackTitle ? `"${trackTitle}" — ${playlistName} playlistine eklendi` : `${playlistName} playlistine eklendi`
              showToast(label)
            }}
          />
        </Suspense>
      )}

      {/* Context Menu — portal-rendered, shown on right-click */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={closeCtxMenu}
          onAddToPlaylistSuccess={(trackTitle, playlistName) => {
            const label = trackTitle ? `"${trackTitle}" — ${playlistName} playlistine eklendi` : `${playlistName} playlistine eklendi`
            showToast(label)
            // Refresh the currently viewed playlist so the new track appears
            if (currentPlaylist?.id) {
              window.lunaAPI?.data.getPlaylist(currentPlaylist.id).then((refreshed) => {
                if (refreshed) setCurrentPlaylist(refreshed)
              }).catch(() => {})
            }
          }}
        />
      )}

      {/* ── Rename Playlist Dialog ────────────────────────────────────────── */}
      {renameDialog && (
        <RenamePlaylistDialog
          currentName={renameDialog.currentName}
          onConfirm={async (newName) => {
            setRenameDialog(null)
            const ok = await window.lunaAPI?.data.renamePlaylist(renameDialog.playlistId, newName)
            if (ok) {
              showToast(`Playlist renamed to "${newName}"`)
              mainContentRef.current?.refreshProfile?.()
            } else {
              showToast('Failed to rename playlist', 'error')
            }
          }}
          onCancel={() => setRenameDialog(null)}
        />
      )}

      {/* ── Delete Playlist Dialog ────────────────────────────────────────── */}
      {deleteDialog && (
        <DeletePlaylistDialog
          name={deleteDialog.name}
          onConfirm={async () => {
            setDeleteDialog(null)
            const ok = await window.lunaAPI?.data.deletePlaylist(deleteDialog.playlistId)
            if (ok) {
              showToast(`"${deleteDialog.name}" deleted`)
              mainContentRef.current?.refreshProfile?.()
            } else {
              showToast('Failed to delete playlist', 'error')
            }
          }}
          onCancel={() => setDeleteDialog(null)}
        />
      )}

      {/* Toast notifications */}
      <Toast toasts={toasts} />
    </div>
  )
}

// ─── Rename Playlist Dialog ───────────────────────────────────────────────────

const RenamePlaylistDialog: React.FC<{
  currentName: string
  onConfirm: (newName: string) => void
  onCancel: () => void
}> = ({ currentName, onConfirm, onCancel }) => {
  const [value, setValue] = useState(currentName)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const handleSubmit = () => {
    const trimmed = value.trim()
    if (trimmed && trimmed !== currentName) {
      onConfirm(trimmed)
    } else {
      onCancel()
    }
  }

  return (
    <div className="luna-dialog-overlay" onClick={onCancel}>
      <div className="luna-dialog" onClick={(e) => e.stopPropagation()}>
        <h3 className="luna-dialog__title">Rename Playlist</h3>
        <input
          ref={inputRef}
          className="luna-dialog__input"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSubmit()
            if (e.key === 'Escape') onCancel()
          }}
          maxLength={150}
        />
        <div className="luna-dialog__actions">
          <button className="luna-dialog__btn luna-dialog__btn--secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="luna-dialog__btn luna-dialog__btn--primary"
            onClick={handleSubmit}
            disabled={!value.trim() || value.trim() === currentName}
          >
            Rename
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Delete Playlist Dialog ───────────────────────────────────────────────────

const DeletePlaylistDialog: React.FC<{
  name: string
  onConfirm: () => void
  onCancel: () => void
}> = ({ name, onConfirm, onCancel }) => {
  return (
    <div className="luna-dialog-overlay" onClick={onCancel}>
      <div className="luna-dialog" onClick={(e) => e.stopPropagation()}>
        <h3 className="luna-dialog__title">Delete Playlist</h3>
        <p className="luna-dialog__text">
          Are you sure you want to delete <strong>"{name}"</strong>? This action cannot be undone.
        </p>
        <div className="luna-dialog__actions">
          <button className="luna-dialog__btn luna-dialog__btn--secondary" onClick={onCancel}>
            Cancel
          </button>
          <button className="luna-dialog__btn luna-dialog__btn--danger" onClick={onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

export default App
