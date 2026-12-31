import React, { useEffect, useState, useCallback, useRef, useMemo, useImperativeHandle } from 'react'
import { Play, ChevronLeft, ChevronRight, Music, User, Shuffle, MoreHorizontal, Plus } from 'lucide-react'
import type {
  HomeSection,
  HomeItem,
  NowPlaying,
  PlaylistSummary,
  ViewType,
  PlaylistDetail,
  BrowseDetail,
  Track,
  SearchResults,
  ArtistDetail,
  ArtistSong,
  ContextMenuSource,
  YTUserInfo,
} from '@shared/types'
import { useDynamicColor } from '../../hooks/useDynamicColor'
import './MainContent.css'

export interface MainContentHandle {
  openArtistById: (artistId: string) => void
  openAlbumById: (albumBrowseId: string) => void
  /** Returns true when the detail view is active (album/playlist/artist). */
  isOnDetailView: () => boolean
  /** Force ProfileView to re-fetch data (e.g. after playlist rename/delete). */
  refreshProfile?: () => void
  /** Navigate back from a detail view (album → home, etc.) without stopping playback. */
  goBack: () => void
}

interface MainContentProps {
  activeView: ViewType
  nowPlaying: NowPlaying | null
  currentPlaylist: PlaylistDetail | null
  isPlaylistLoading: boolean
  onNavigate: (view: ViewType) => void
  /** Called when a home-feed browse card is opened, so App clears sidebar playlist state. */
  onClearDetail: () => void
  // Search
  searchQuery: string
  searchResults: SearchResults | null
  isSearching: boolean
  /** Called on right-click within any content area; App.tsx builds the menu from source. */
  onContextMenu?: (e: React.MouseEvent, source: ContextMenuSource) => void
}

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 6) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const MainContent = React.forwardRef<MainContentHandle, MainContentProps>(({
  activeView,
  nowPlaying,
  currentPlaylist,
  isPlaylistLoading,
  onNavigate,
  onClearDetail,
  searchQuery,
  searchResults,
  isSearching,
  onContextMenu,
}, ref) => {
  const [homeFeed, setHomeFeed] = useState<HomeSection[]>([])
  const [browseDetail, setBrowseDetail] = useState<BrowseDetail | null>(null)
  const [isBrowseLoading, setIsBrowseLoading] = useState(false)
  const [browseError, setBrowseError] = useState<string | null>(null)
  const [artistDetail, setArtistDetail] = useState<ArtistDetail | null>(null)
  const [isArtistLoading, setIsArtistLoading] = useState(false)
  const [artistError, setArtistError] = useState<string | null>(null)
  // Remember which view the user came from so back button can restore it.
  const prevViewRef = useRef<ViewType>('home')
  // When navigating from artist page → album, save the artist so back can restore it.
  const savedArtistForBackRef = useRef<ArtistDetail | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [profileRefreshKey, setProfileRefreshKey] = useState(0)
  // Log the first getBrowseDetail response to console so we can verify response shape
  const firstBrowseLogRef = useRef(true)

  useEffect(() => {
    if (!window.lunaAPI) return

    window.lunaAPI.data.getHomeFeed().then((result) => {
      if ('error' in result) {
        console.warn('[MainContent] getHomeFeed error:', result.error)
      } else {
        setHomeFeed(result)
      }
    })

    const cleanup = window.lunaAPI.onYtHomeFeedUpdated(setHomeFeed)
    return cleanup
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0)
  }, [activeView])

  // When the sidebar triggers a playlist load, clear our local browse/artist state.
  useEffect(() => {
    if (isPlaylistLoading) {
      setBrowseDetail(null)
      setIsBrowseLoading(false)
      setArtistDetail(null)
      setIsArtistLoading(false)
    }
  }, [isPlaylistLoading])

  // ── Load a browseId album/playlist into the detail view ──────────────────────
  const openBrowseDetail = useCallback((browseId: string) => {
    onClearDetail()
    setBrowseDetail(null)
    setBrowseError(null)
    setIsBrowseLoading(true)
    setArtistDetail(null)
    setArtistError(null)
    setIsArtistLoading(false)
    prevViewRef.current = activeView
    onNavigate('detail')

    window.lunaAPI?.data.getBrowseDetail(browseId).then((detail) => {
      if (detail) {
        if (firstBrowseLogRef.current) {
          firstBrowseLogRef.current = false
          console.log('[Card] getBrowseDetail first response:', {
            id: detail.id,
            type: detail.type,
            title: detail.title,
            artist: detail.artist,
            year: detail.year,
            trackCount: detail.trackCount,
            firstTrack: detail.tracks[0] ?? null,
          })
        }
        setBrowseDetail(detail)
      } else {
        console.warn('[Card] getBrowseDetail returned null for', browseId)
        setBrowseError('Content could not be loaded.')
      }
      setIsBrowseLoading(false)
    }).catch((e) => {
      console.error('[Card] getBrowseDetail failed:', e)
      setIsBrowseLoading(false)
      setBrowseError('Failed to load. Check your connection.')
    })
  }, [activeView, onNavigate, onClearDetail])

  // ── Load an artist page ────────────────────────────────────────────────────
  const openArtistDetail = useCallback((artistId: string) => {
    onClearDetail()
    setArtistDetail(null)
    setArtistError(null)
    setIsArtistLoading(true)
    setBrowseDetail(null)
    setBrowseError(null)
    setIsBrowseLoading(false)
    prevViewRef.current = activeView
    onNavigate('detail')

    window.lunaAPI?.data.getArtist(artistId).then((detail) => {
      if (detail) {
        console.log('[Artist] getArtist first response:', {
          artistId: detail.artistId,
          name: detail.name,
          subscribers: detail.subscribers,
          thumbnail: detail.thumbnail,
          banner: detail.banner,
          songCount: detail.songs.length,
          albumCount: detail.albums.length,
          singleCount: detail.singles.length,
          description: detail.description?.slice(0, 100),
        })
        setArtistDetail(detail)
      } else {
        console.warn('[Artist] getArtist returned null for', artistId)
        setArtistError('Artist page could not be loaded.')
      }
      setIsArtistLoading(false)
    }).catch((e) => {
      console.error('[Artist] getArtist failed:', e)
      setIsArtistLoading(false)
      setArtistError('Failed to load artist. Check your connection.')
    })
  }, [activeView, onNavigate, onClearDetail])

  // ── Load an album detail page ──────────────────────────────────────────────
  // Also clears artistDetail so album view takes priority in render.
  // If we're currently on an artist page, saves the artist so back can restore it.
  const openAlbumById = useCallback((albumBrowseId: string) => {
    if (artistDetail) {
      // Coming from artist page: save artist for back navigation, keep prevViewRef
      // pointing to wherever the artist page came from (e.g. 'home').
      savedArtistForBackRef.current = artistDetail
    } else {
      // Coming from elsewhere (e.g. PlayerBar): normal prev view tracking.
      savedArtistForBackRef.current = null
      prevViewRef.current = activeView
    }

    onClearDetail()
    setArtistDetail(null)       // clear artist so browseDetail takes render priority
    setIsArtistLoading(false)
    setBrowseDetail(null)
    setIsBrowseLoading(true)
    onNavigate('detail')

    window.lunaAPI?.data.getAlbum(albumBrowseId).then((detail) => {
      if (detail) {
        setBrowseDetail(detail)
      } else {
        console.warn('[Album] getAlbum returned null for', albumBrowseId)
      }
      setIsBrowseLoading(false)
    }).catch((e) => {
      console.error('[Album] getAlbum failed:', e)
      setIsBrowseLoading(false)
    })
  }, [artistDetail, activeView, onNavigate, onClearDetail])

  const handleItemClick = useCallback((item: HomeItem) => {
    console.log('[Card Click]', item.title, '| browseId:', item.browseId ?? '(none)', '| videoId:', item.videoId ?? '(none)')

    if (item.browseId) {
      const id = item.browseId

      // Album (MPRE / MPREb_ / OLAK) → fetch album detail via dedicated getAlbum() endpoint
      if (id.startsWith('MPRE') || id.startsWith('OLAK')) {
        console.log('[Card Click] → album detail view:', id)
        openAlbumById(id)
        return
      }

      // Playlist (VL / PL) → fetch playlist detail view
      if (id.startsWith('VL') || id.startsWith('PL')) {
        console.log('[Card Click] → playlist detail view:', id)
        openBrowseDetail(id)
        return
      }

      // MPED = single-track browse page → play using item.videoId
      if (id.startsWith('MPED')) {
        if (item.videoId) {
          console.log('[Card Click] → single track play:', item.videoId)
          window.lunaAPI?.ytm.navigate({ videoId: item.videoId })
        } else {
          console.warn('[Card Click] MPED card has no videoId field:', id)
        }
        return
      }

      // Artist channel (UC) → open ArtistView in Luna UI
      if (id.startsWith('UC')) {
        console.log('[Card Click] → artist view:', id)
        openArtistDetail(id)
        return
      }

      // Radio/Mix playlists (RDCLAK, RDTMAK, etc.) → open as playlist detail
      if (id.startsWith('RD')) {
        console.log('[Card Click] → radio/mix playlist detail view:', id)
        openBrowseDetail('VL' + id)
        return
      }

      // Feature pages (FE) → pass through to YTM
      if (id.startsWith('FE')) {
        console.log('[Card Click] → YTM browse:', id)
        window.lunaAPI?.ytm.navigate({ browseId: id })
        return
      }

      console.warn('[Card Click] unrecognised browseId prefix, no action:', id)
      return
    }

    // Direct video — play immediately
    if (item.videoId) {
      console.log('[Card Click] → direct play:', item.videoId)
      window.lunaAPI?.ytm.navigate({ videoId: item.videoId, playlistId: item.playlistId })
      return
    }

    // Direct playlist — open detail view (don't navigate ytmView to avoid stopping playback)
    if (item.playlistId) {
      console.log('[Card Click] → playlist detail view:', item.playlistId)
      const detailId = item.playlistId.startsWith('PL') ? `VL${item.playlistId}` : item.playlistId
      openBrowseDetail(detailId)
      return
    }

    console.warn('[Card Click] ignored — no navigation target:', item.title)
  }, [openBrowseDetail, openArtistDetail, openAlbumById, activeView, onNavigate, onClearDetail])

  const handleBrowseBack = useCallback(() => {
    setBrowseDetail(null)
    setIsBrowseLoading(false)

    if (savedArtistForBackRef.current) {
      // We came from an artist page — restore it instead of jumping to prevView.
      setArtistDetail(savedArtistForBackRef.current)
      setIsArtistLoading(false)
      savedArtistForBackRef.current = null
      // Stay in 'detail' view; artistDetail is now set so ArtistView will render.
    } else {
      setArtistDetail(null)
      setIsArtistLoading(false)
      onNavigate(prevViewRef.current)
    }
  }, [onNavigate])

  useImperativeHandle(ref, () => ({
    openArtistById: openArtistDetail,
    openAlbumById,
    isOnDetailView: () => activeView === 'detail',
    goBack: handleBrowseBack,
    refreshProfile: () => setProfileRefreshKey((k) => k + 1),
  }), [openArtistDetail, openAlbumById, activeView, handleBrowseBack])

  const handleBrowseTrackClick = useCallback((track: Track, detail: BrowseDetail) => {
    // For playlists, derive playlistId from the browse ID.
    // For albums, use the album's own playlistId (OLAK...) extracted from YTM data
    // so that YouTube Music loads the track within the album queue context.
    const playlistId = detail.type === 'playlist'
      ? detail.id.replace(/^VL/, '')
      : detail.playlistId
    window.lunaAPI?.ytm.navigate({ videoId: track.videoId, playlistId })
  }, [])

  const handleTrackClick = useCallback((track: Track, playlist: PlaylistDetail) => {
    window.lunaAPI?.ytm.navigate({
      videoId: track.videoId,
      playlistId: playlist.id.replace(/^VL/, ''),
    })
  }, [])

  const handleCardContextMenu = useCallback((e: React.MouseEvent, item: HomeItem) => {
    onContextMenu?.(e, { type: 'card', item })
  }, [onContextMenu])

  return (
    <div className="main-content" ref={scrollRef}>
      {activeView === 'home' && (
        <HomeView homeFeed={homeFeed} onItemClick={handleItemClick} onContextMenu={handleCardContextMenu} />
      )}

      {activeView === 'explore' && (
        <ExploreView homeFeed={homeFeed} onItemClick={handleItemClick} onContextMenu={handleCardContextMenu} />
      )}

      {activeView === 'library' && (
        <LibraryView onItemClick={handleItemClick} onContextMenu={handleCardContextMenu} />
      )}

      {activeView === 'search' && (
        <SearchResultsView
          query={searchQuery}
          results={searchResults}
          isLoading={isSearching}
          onItemClick={handleItemClick}
          onTrackPlay={(track) => window.lunaAPI?.ytm.navigate({ videoId: track.videoId })}
          onContextMenu={(e, track) => onContextMenu?.(e, { type: 'search-track', track })}
        />
      )}

      {activeView === 'profile' && (
        <ProfileView
          key={profileRefreshKey}
          onItemClick={handleItemClick}
          onContextMenu={handleCardContextMenu}
          onPlaylistContextMenu={(e, playlist) => onContextMenu?.(e, { type: 'playlist-card', playlist })}
        />
      )}

      {activeView === 'detail' && (
        // Priority: artist > browse detail > playlist detail (sidebar)
        artistDetail
          ? <ArtistView
              artist={artistDetail}
              onBack={handleBrowseBack}
              onItemClick={handleItemClick}
              onSongPlay={(song) => window.lunaAPI?.ytm.navigate({ videoId: song.videoId })}
              onContextMenu={(e, song) => onContextMenu?.(e, { type: 'artist-song', song })}
            />
          : isArtistLoading
            ? <ArtistSkeleton onBack={handleBrowseBack} />
            : artistError
              ? <div className="main-content__error">
                  <button className="main-content__error-back" onClick={handleBrowseBack}>← Back</button>
                  <p className="main-content__error-text">{artistError}</p>
                  <button className="main-content__error-retry" onClick={handleBrowseBack}>Go Back</button>
                </div>
            : browseDetail
              ? <BrowseDetailView
                  detail={browseDetail}
                  onBack={handleBrowseBack}
                  onTrackClick={(track) => handleBrowseTrackClick(track, browseDetail)}
                  onContextMenu={(e, track) => onContextMenu?.(e, { type: 'browse-track', track, browseType: browseDetail.type, browseId: browseDetail.id })}
                  onPlaylistMenu={browseDetail.type === 'playlist' ? (e) => onContextMenu?.(e, {
                    type: 'playlist-card',
                    playlist: { id: browseDetail.id, name: browseDetail.title, thumbnail: browseDetail.thumbnail ?? null, trackCount: browseDetail.tracks.length },
                  }) : undefined}
                  currentVideoId={nowPlaying?.videoId}
                />
              : isBrowseLoading
                ? <BrowseDetailSkeleton onBack={handleBrowseBack} />
                : browseError
                  ? <div className="main-content__error">
                      <button className="main-content__error-back" onClick={handleBrowseBack}>← Back</button>
                      <p className="main-content__error-text">{browseError}</p>
                      <button className="main-content__error-retry" onClick={handleBrowseBack}>Go Back</button>
                    </div>
                : currentPlaylist
                  ? <PlaylistDetailView
                      playlist={currentPlaylist}
                      onTrackClick={(track) => handleTrackClick(track, currentPlaylist)}
                      onContextMenu={(e, track) => onContextMenu?.(e, { type: 'playlist-track', track, playlistId: currentPlaylist.id })}
                      onPlaylistMenu={(e) => onContextMenu?.(e, {
                        type: 'playlist-card',
                        playlist: { id: currentPlaylist.id, name: currentPlaylist.title, thumbnail: currentPlaylist.thumbnail ?? null, trackCount: currentPlaylist.trackCount },
                      })}
                      currentVideoId={nowPlaying?.videoId}
                    />
                  : isPlaylistLoading
                    ? <PlaylistDetailSkeleton />
                    : <div className="main-content__placeholder">
                        <p className="main-content__placeholder-text">
                          {nowPlaying?.title
                            ? `Now playing: ${nowPlaying.title}`
                            : 'Select content from the sidebar'}
                        </p>
                      </div>
      )}
    </div>
  )
})

MainContent.displayName = 'MainContent'

// ─── Scroll Row ──────────────────────────────────────────────────────────────

interface ScrollRowProps {
  children: React.ReactNode
}

const ScrollRow: React.FC<ScrollRowProps> = ({ children }) => {
  const rowRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const checkScroll = useCallback(() => {
    const el = rowRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4)
  }, [])

  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    checkScroll()
    el.addEventListener('scroll', checkScroll, { passive: true })
    const ro = new ResizeObserver(checkScroll)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', checkScroll)
      ro.disconnect()
    }
  }, [checkScroll])

  const scroll = useCallback((dir: -1 | 1) => {
    const el = rowRef.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth * 0.75, behavior: 'smooth' })
  }, [])

  return (
    <div className="scroll-row">
      {canScrollLeft && (
        <button
          className="scroll-row__chevron scroll-row__chevron--left"
          onClick={() => scroll(-1)}
          aria-label="Scroll left"
        >
          <ChevronLeft size={20} strokeWidth={2} />
        </button>
      )}
      <div className="scroll-row__track" ref={rowRef}>
        {children}
      </div>
      {canScrollRight && (
        <button
          className="scroll-row__chevron scroll-row__chevron--right"
          onClick={() => scroll(1)}
          aria-label="Scroll right"
        >
          <ChevronRight size={20} strokeWidth={2} />
        </button>
      )}
    </div>
  )
}

// ─── Card Component (scroll-row use — fixed pixel widths) ────────────────────

interface CardProps {
  item: HomeItem
  size: 'hero' | 'large' | 'medium' | 'small'
  onClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const CARD_SIZES = {
  hero: 260,
  large: 220,
  medium: 176,
  small: 140,
} as const

const Card: React.FC<CardProps> = ({ item, size, onClick, onContextMenu }) => {
  const dim = CARD_SIZES[size]
  const [imgFailed, setImgFailed] = useState(false)

  const handleImgError = useCallback(() => {
    setImgFailed(true)
  }, [])

  const showImage = item.thumbnail && !imgFailed

  return (
    <button
      className={`card card--${size}`}
      onClick={() => onClick(item)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, item) } : undefined}
      title={item.title}
    >
      <div className="card__art" style={{ width: dim, height: dim }}>
        {showImage ? (
          <img
            className="card__img"
            src={item.thumbnail}
            alt={item.title}
            width={dim}
            height={dim}
            loading="lazy"
            draggable={false}
            onError={handleImgError}
          />
        ) : (
          <div className="card__img-empty">
            <Music
              size={dim * 0.25}
              strokeWidth={1.5}
              color="var(--luna-text-disabled)"
            />
          </div>
        )}
        <div className="card__play">
          <Play size={18} strokeWidth={2.5} fill="currentColor" />
        </div>
      </div>
      <span className="card__title">{item.title}</span>
      <span className="card__subtitle">{item.subtitle}</span>
    </button>
  )
}

// ─── Library Card (grid use — fills column width) ────────────────────────────
// Distinct from Card: uses aspect-ratio 1:1 via CSS so it fills the grid cell.

interface LibraryCardProps {
  item: HomeItem
  onClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const LibraryCard: React.FC<LibraryCardProps> = ({ item, onClick, onContextMenu }) => {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = item.thumbnail && !imgFailed

  return (
    <button
      className="library-card"
      onClick={() => onClick(item)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, item) } : undefined}
      title={item.title}
    >
      <div className="library-card__art">
        {showImage ? (
          <img
            className="library-card__img"
            src={item.thumbnail}
            alt={item.title}
            loading="lazy"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="library-card__img-empty">
            <Music size={40} strokeWidth={1.5} color="var(--luna-text-disabled)" />
          </div>
        )}
        <div className="library-card__play">
          <Play size={18} strokeWidth={2.5} fill="currentColor" />
        </div>
      </div>
      <span className="library-card__title">{item.title}</span>
      <span className="library-card__subtitle">{item.subtitle}</span>
    </button>
  )
}

// ─── Quick Pick Card (compact rectangular row — grid use) ──────────────────

interface QuickPickCardProps {
  item: HomeItem
  onClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const QuickPickCard: React.FC<QuickPickCardProps> = ({ item, onClick, onContextMenu }) => {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = item.thumbnail && !imgFailed

  return (
    <button
      className="quick-pick-card"
      onClick={() => onClick(item)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, item) } : undefined}
      title={item.title}
    >
      <div className="quick-pick-card__art">
        {showImage ? (
          <img
            className="quick-pick-card__img"
            src={item.thumbnail}
            alt={item.title}
            width={48}
            height={48}
            loading="lazy"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="quick-pick-card__img-empty">
            <Music size={20} strokeWidth={1.5} color="var(--luna-text-disabled)" />
          </div>
        )}
        <div className="quick-pick-card__play">
          <Play size={12} strokeWidth={2.5} fill="currentColor" />
        </div>
      </div>
      <div className="quick-pick-card__info">
        <span className="quick-pick-card__title">{item.title}</span>
        <span className="quick-pick-card__subtitle">{item.subtitle}</span>
      </div>
    </button>
  )
}

// ─── Compact List Card (wide rectangular — scroll row use) ─────────────────

interface CompactListCardProps {
  item: HomeItem
  onClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const CompactListCard: React.FC<CompactListCardProps> = ({ item, onClick, onContextMenu }) => {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = item.thumbnail && !imgFailed

  return (
    <button
      className="compact-list-card"
      onClick={() => onClick(item)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, item) } : undefined}
      title={item.title}
    >
      <div className="compact-list-card__art">
        {showImage ? (
          <img
            className="compact-list-card__img"
            src={item.thumbnail}
            alt={item.title}
            width={64}
            height={64}
            loading="lazy"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="compact-list-card__img-empty">
            <Music size={24} strokeWidth={1.5} color="var(--luna-text-disabled)" />
          </div>
        )}
        <div className="compact-list-card__play">
          <Play size={14} strokeWidth={2.5} fill="currentColor" />
        </div>
      </div>
      <div className="compact-list-card__info">
        <span className="compact-list-card__title">{item.title}</span>
        <span className="compact-list-card__subtitle">{item.subtitle}</span>
      </div>
    </button>
  )
}

// ─── Section Layout System ──────────────────────────────────────────────────

type SectionLayout = 'quick-picks' | 'hero-carousel' | 'compact-list' | 'standard-grid' | 'square-grid' | 'scroll-row'

const COMPACT_LIST_KEYWORDS = [
  'listen again', 'tekrar dinle', 'your mix', 'senin miksın',
  'recently played', 'son dinlenen', 'quick picks', 'hızlı seçimler',
  'baştan kaydır', 'forgotten favorites', 'unutulan favoriler',
]

const SQUARE_GRID_KEYWORDS = [
  'new release', 'yeni çıkan', 'trending', 'popüler', 'charts',
  'top songs', 'en çok dinlenen', 'hot', 'viral', 'moods',
]

function getSectionLayout(section: HomeSection, index: number): SectionLayout {
  if (index === 0) return 'quick-picks'
  if (index === 1) return 'hero-carousel'

  const titleLower = section.title.toLowerCase()

  // Keyword-based layout — but only every other match to avoid repetition
  if (COMPACT_LIST_KEYWORDS.some(kw => titleLower.includes(kw))) return 'compact-list'
  if (SQUARE_GRID_KEYWORDS.some(kw => titleLower.includes(kw))) return 'square-grid'

  const videoCount = section.items.filter(i => i.itemType === 'video').length
  if (section.items.length > 0 && videoCount / section.items.length > 0.7) return 'compact-list'

  if (section.items.length > 0 && section.items.length <= 8) return 'standard-grid'

  // Cycle pattern: scroll-row dominates, with occasional variety
  // 2,3 → scroll-row, 4 → square-grid, 5,6,7 → scroll-row, 8 → compact-list, repeat
  const cycle = (index - 2) % 6
  if (cycle === 2) return 'square-grid'
  if (cycle === 5) return 'compact-list'

  return 'scroll-row'
}

function getSectionSize(index: number): 'large' | 'medium' | 'small' {
  const cycle = index % 2
  if (cycle === 0) return 'medium'
  return 'small'
}

function renderSectionLayout(
  layout: SectionLayout,
  section: HomeSection,
  sectionIndex: number,
  onItemClick: (item: HomeItem) => void,
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
): React.ReactNode {
  switch (layout) {
    case 'quick-picks':
      return (
        <div className="quick-picks-grid">
          {section.items.slice(0, 12).map((item, ci) => (
            <QuickPickCard
              key={`qp-${item.title}-${ci}`}
              item={item}
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )

    case 'hero-carousel':
      return (
        <ScrollRow>
          {section.items.map((item, ci) => (
            <Card
              key={`hero-${item.title}-${ci}`}
              item={item}
              size="hero"
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </ScrollRow>
      )

    case 'compact-list':
      return (
        <ScrollRow>
          {section.items.map((item, ci) => (
            <CompactListCard
              key={`cl-${item.title}-${ci}`}
              item={item}
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </ScrollRow>
      )

    case 'standard-grid':
      return (
        <div className="home-grid">
          {section.items.map((item, ci) => (
            <LibraryCard
              key={`grid-${item.title}-${ci}`}
              item={item}
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )

    case 'square-grid':
      return (
        <div className="square-grid">
          {section.items.slice(0, 16).map((item, ci) => (
            <Card
              key={`sq-${item.title}-${ci}`}
              item={item}
              size="medium"
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )

    case 'scroll-row': {
      const size = getSectionSize(sectionIndex)
      return (
        <ScrollRow>
          {section.items.map((item, ci) => (
            <Card
              key={`sr-${item.title}-${ci}`}
              item={item}
              size={size}
              onClick={onItemClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </ScrollRow>
      )
    }
  }
}

// ─── Home View ───────────────────────────────────────────────────────────────

interface FeedViewProps {
  homeFeed: HomeSection[]
  onItemClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const HomeView: React.FC<FeedViewProps> = ({ homeFeed, onItemClick, onContextMenu }) => {
  const [extraSections, setExtraSections] = useState<HomeSection[]>([])

  useEffect(() => {
    if (!window.lunaAPI) return

    // Fetch explore + library in parallel to enrich the home feed
    const fetchExtra = async () => {
      const results = await Promise.allSettled([
        window.lunaAPI.data.getExploreFeed(),
        window.lunaAPI.data.getLibrary(),
      ])

      const extra: HomeSection[] = []
      const existingTitles = new Set(homeFeed.map(s => s.title.toLowerCase()))

      for (const result of results) {
        if (result.status === 'fulfilled' && !('error' in result.value)) {
          for (const section of result.value) {
            // Avoid duplicate sections
            if (!existingTitles.has(section.title.toLowerCase())) {
              extra.push(section)
              existingTitles.add(section.title.toLowerCase())
            }
          }
        }
      }

      if (extra.length > 0) setExtraSections(extra)
    }

    // Fetch after a short delay to not block initial render
    const timer = setTimeout(fetchExtra, 800)
    return () => clearTimeout(timer)
  }, [homeFeed])

  const allSections = useMemo(() => {
    if (extraSections.length === 0) return homeFeed

    // Interleave: home sections first, then mix in extra sections
    const merged: HomeSection[] = [...homeFeed]
    let insertIdx = Math.min(3, merged.length) // Start inserting after 3rd home section

    for (const extra of extraSections) {
      merged.splice(insertIdx, 0, extra)
      insertIdx += 3 // Space them out every 3 sections
      if (insertIdx > merged.length) insertIdx = merged.length
    }

    return merged
  }, [homeFeed, extraSections])

  return (
    <>
      <div className="main-content__hero">
        <h1 className="main-content__greeting">{getGreeting()}</h1>
        <p className="main-content__subtitle">Welcome to Luna</p>
      </div>

      {allSections.length > 0 ? (
        allSections.map((section, si) => {
          const layout = getSectionLayout(section, si)
          return (
            <div key={`${section.title}-${si}`} className="main-content__section">
              <h2 className="main-content__section-title">{section.title}</h2>
              {renderSectionLayout(layout, section, si, onItemClick, onContextMenu)}
            </div>
          )
        })
      ) : (
        <div className="main-content__empty-feed">
          <div className="main-content__empty-icon">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <circle cx="24" cy="24" r="20" stroke="var(--luna-text-disabled)" strokeWidth="1.5" />
              <path d="M20 18L30 24L20 30V18Z" fill="var(--luna-text-disabled)" />
            </svg>
          </div>
          <p className="main-content__empty-text">Loading your music...</p>
          <p className="main-content__empty-hint">
            Play a song on YouTube Music to get started
          </p>
        </div>
      )}
    </>
  )
}

// ─── Explore View ────────────────────────────────────────────────────────────

const ExploreView: React.FC<FeedViewProps> = ({ homeFeed, onItemClick, onContextMenu }) => {
  return (
    <>
      <div className="main-content__hero">
        <h1 className="main-content__greeting">Explore</h1>
        <p className="main-content__subtitle">Discover new music</p>
      </div>

      {homeFeed.map((section, si) => {
        const size = getSectionSize(si)
        return (
          <div key={`explore-${section.title}-${si}`} className="main-content__section">
            <h2 className="main-content__section-title">{section.title}</h2>
            <ScrollRow>
              {section.items.map((item, ci) => (
                <Card
                  key={`explore-${item.title}-${ci}`}
                  item={item}
                  size={size}
                  onClick={onItemClick}
                  onContextMenu={onContextMenu}
                />
              ))}
            </ScrollRow>
          </div>
        )
      })}
    </>
  )
}

// ─── Library View ─────────────────────────────────────────────────────────────
// Shows user's playlists (from getPlaylists) as a grid, plus any additional
// sections returned by getLibrary() — artists, albums, subscriptions, etc.
// getLibrary() logs the raw youtubei.js structure on first load for discovery.

interface LibraryViewProps {
  onItemClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
}

const LibraryView: React.FC<LibraryViewProps> = ({ onItemClick, onContextMenu }) => {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [librarySections, setLibrarySections] = useState<HomeSection[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!window.lunaAPI) return
    setIsLoading(true)
    setError(null)

    Promise.all([
      window.lunaAPI.data.getPlaylists(),
      window.lunaAPI.data.getLibrary(),
    ]).then(([playlistResult, libraryResult]) => {
      if ('error' in playlistResult) {
        console.warn('[Library] getPlaylists error:', playlistResult.error)
        if (playlistResult.error === 'not-authenticated') {
          setError('not-authenticated')
        }
      } else {
        setPlaylists(playlistResult)
      }

      if ('error' in libraryResult) {
        console.warn('[Library] getLibrary error:', libraryResult.error)
      } else {
        // Filter out sections that are obviously playlist duplicates (title match)
        const extraSections = libraryResult.filter(
          (s) => !s.title.toLowerCase().includes('playlist'),
        )
        setLibrarySections(extraSections)
      }

      setIsLoading(false)
    }).catch((e) => {
      console.error('[Library] data fetch failed:', e)
      setIsLoading(false)
    })
  }, [])

  // Convert PlaylistSummary → HomeItem for LibraryCard
  const playlistItems: HomeItem[] = playlists.map((pl) => {
    const parts: string[] = []
    if (pl.author) parts.push(pl.author)
    if (pl.trackCount != null) parts.push(`${pl.trackCount} track${pl.trackCount !== 1 ? 's' : ''}`)
    return {
      title: pl.name,
      subtitle: parts.length > 0 ? parts.join(' · ') : 'Playlist',
      thumbnail: pl.thumbnail ?? '',
      browseId: pl.id,
      itemType: 'playlist' as const,
    }
  })

  if (isLoading) {
    return (
      <>
        <div className="main-content__hero">
          <h1 className="main-content__greeting">Your Library</h1>
          <p className="main-content__subtitle">Loading...</p>
        </div>
        <div className="main-content__section">
          <h2 className="main-content__section-title">Playlists</h2>
          <div className="library-grid">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="library-card-skeleton">
                <div className="skeleton-block library-card-skeleton__art" />
                <div className="skeleton-line" style={{ width: '72%', height: 14, marginTop: 8 }} />
                <div className="skeleton-line" style={{ width: '48%', height: 12, marginTop: 4 }} />
              </div>
            ))}
          </div>
        </div>
      </>
    )
  }

  if (error === 'not-authenticated') {
    return (
      <>
        <div className="main-content__hero">
          <h1 className="main-content__greeting">Your Library</h1>
          <p className="main-content__subtitle">Sign in to see your music</p>
        </div>
        <div className="main-content__empty-feed">
          <p className="main-content__empty-text">Not signed in</p>
          <p className="main-content__empty-hint">Sign in to YouTube Music to access your library</p>
        </div>
      </>
    )
  }

  const totalItems = playlistItems.length + librarySections.reduce((n, s) => n + s.items.length, 0)

  return (
    <>
      <div className="main-content__hero">
        <h1 className="main-content__greeting">Your Library</h1>
        <p className="main-content__subtitle">
          {playlists.length > 0
            ? `${playlists.length} playlist${playlists.length !== 1 ? 's' : ''}`
            : 'Your saved music'}
        </p>
      </div>

      {/* Playlists grid */}
      {playlistItems.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Playlists</h2>
          <div className="library-grid">
            {playlistItems.map((item, i) => (
              <LibraryCard
                key={`lib-pl-${item.browseId ?? i}`}
                item={item}
                onClick={onItemClick}
                onContextMenu={onContextMenu}
              />
            ))}
          </div>
        </div>
      )}

      {/* Extra sections (artists, albums, subscriptions…) from getLibrary() */}
      {librarySections.map((section, si) => (
        <div key={`lib-section-${si}`} className="main-content__section">
          <h2 className="main-content__section-title">{section.title}</h2>
          <div className="library-grid">
            {section.items.map((item, ci) => (
              <LibraryCard
                key={`lib-s${si}-${ci}`}
                item={item}
                onClick={onItemClick}
                onContextMenu={onContextMenu}
              />
            ))}
          </div>
        </div>
      ))}

      {totalItems === 0 && (
        <div className="main-content__empty-feed">
          <p className="main-content__empty-text">No library content found</p>
          <p className="main-content__empty-hint">
            Your playlists and saved music will appear here
          </p>
        </div>
      )}
    </>
  )
}

// ─── Profile View ────────────────────────────────────────────────────────────

interface ProfileViewProps {
  onItemClick: (item: HomeItem) => void
  onContextMenu?: (e: React.MouseEvent, item: HomeItem) => void
  onPlaylistContextMenu?: (e: React.MouseEvent, playlist: PlaylistSummary) => void
}

// Section title keywords for filtering home feed "recently played" sections
const RECENT_KW = ['listen again', 'tekrar dinle', 'recently played', 'son dinlenen', 'forgotten favorites']

const ProfileView: React.FC<ProfileViewProps> = ({ onItemClick, onContextMenu, onPlaylistContextMenu }) => {
  const [userInfo, setUserInfo] = useState<YTUserInfo | null>(null)
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [recentItems, setRecentItems] = useState<HomeItem[]>([])
  const [followedArtists, setFollowedArtists] = useState<HomeItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    if (!window.lunaAPI) return
    setIsLoading(true)

    Promise.all([
      window.lunaAPI.data.getUser(),
      window.lunaAPI.data.getPlaylists(),
      window.lunaAPI.data.getHomeFeed(),
      window.lunaAPI.data.getSubscribedArtists(),
    ]).then(([user, playlistResult, homeFeedResult, subscribedResult]) => {
      // User info
      if (user) setUserInfo(user)

      // Playlists
      if (!('error' in playlistResult)) {
        setPlaylists(playlistResult)
      }

      // Recently played — filter home feed sections by keyword
      if (!('error' in homeFeedResult)) {
        const recent = homeFeedResult
          .filter((s) => RECENT_KW.some((kw) => s.title.toLowerCase().includes(kw)))
          .flatMap((s) => s.items)
          .slice(0, 20)
        setRecentItems(recent)
      }

      // Followed artists — from dedicated subscribed artists endpoint
      if (!('error' in subscribedResult)) {
        console.log('[Profile] Subscribed artists:', subscribedResult.length)
        setFollowedArtists(subscribedResult)
      }

      setIsLoading(false)
    }).catch((e) => {
      console.error('[Profile] data fetch failed:', e)
      setIsLoading(false)
    })
  }, [])

  // Convert PlaylistSummary → HomeItem for card display
  const playlistItems: HomeItem[] = useMemo(() => playlists.map((pl) => {
    const parts: string[] = []
    if (pl.author) parts.push(pl.author)
    if (pl.trackCount != null) parts.push(`${pl.trackCount} track${pl.trackCount !== 1 ? 's' : ''}`)
    return {
      title: pl.name,
      subtitle: parts.length > 0 ? parts.join(' · ') : 'Playlist',
      thumbnail: pl.thumbnail ?? '',
      browseId: pl.id,
      itemType: 'playlist' as const,
    }
  }), [playlists])

  if (isLoading) {
    return (
      <>
        {/* Hero skeleton */}
        <div className="profile-hero profile-hero--skeleton">
          <div className="profile-hero__avatar-wrap">
            <div className="skeleton-block profile-hero__avatar" />
          </div>
          <div className="profile-hero__info">
            <div className="skeleton-line" style={{ width: 200, height: 32, marginBottom: 8 }} />
            <div className="skeleton-line" style={{ width: 140, height: 16 }} />
          </div>
        </div>
        {/* Playlists skeleton */}
        <div className="main-content__section">
          <div className="skeleton-line" style={{ width: 140, height: 18, marginBottom: 16 }} />
          <div className="library-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="library-card-skeleton">
                <div className="skeleton-block library-card-skeleton__art" />
                <div className="skeleton-line" style={{ width: '72%', height: 14, marginTop: 8 }} />
                <div className="skeleton-line" style={{ width: '48%', height: 12, marginTop: 4 }} />
              </div>
            ))}
          </div>
        </div>
      </>
    )
  }

  const initials = userInfo?.name ? userInfo.name.charAt(0).toUpperCase() : '?'

  return (
    <>
      {/* ── Hero Section ─────────────────────────────────────────────────────── */}
      <div className="profile-hero">
        <div className="profile-hero__avatar-wrap">
          {userInfo?.avatar && !avatarFailed ? (
            <img
              className="profile-hero__avatar"
              src={userInfo.avatar}
              alt={userInfo.name}
              width={140}
              height={140}
              draggable={false}
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <div className="profile-hero__avatar-fallback">{initials}</div>
          )}
        </div>
        <div className="profile-hero__info">
          <h1 className="profile-hero__name">{userInfo?.name || 'User'}</h1>
          <div className="profile-hero__stats">
            <span className="profile-hero__stat">
              <strong>{playlists.length}</strong> Playlist{playlists.length !== 1 ? 's' : ''}
            </span>
            {followedArtists.length > 0 && (
              <>
                <span className="profile-hero__stat-dot" />
                <span className="profile-hero__stat">
                  <strong>{followedArtists.length}</strong> Following
                </span>
              </>
            )}
          </div>
          {userInfo?.isPremium && (
            <span className="profile-hero__badge">Premium</span>
          )}
        </div>
      </div>

      {/* ── Your Playlists ───────────────────────────────────────────────────── */}
      {playlistItems.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Your Playlists</h2>
          <div className="profile-playlists-grid">
            {playlistItems.map((item, i) => (
              <ProfilePlaylistCard
                key={`profile-pl-${item.browseId ?? i}`}
                item={item}
                playlist={playlists[i]}
                trackCount={playlists[i]?.trackCount}
                onClick={onItemClick}
                onPlaylistContextMenu={onPlaylistContextMenu}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Recently Played ──────────────────────────────────────────────────── */}
      {recentItems.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Recently Played</h2>
          <ScrollRow>
            {recentItems.map((item, i) => (
              <Card
                key={`profile-recent-${item.videoId ?? item.browseId ?? i}`}
                item={item}
                size="medium"
                onClick={onItemClick}
                onContextMenu={onContextMenu}
              />
            ))}
          </ScrollRow>
        </div>
      )}

      {/* ── Following ────────────────────────────────────────────────────────── */}
      {followedArtists.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Following</h2>
          <ScrollRow>
            {followedArtists.map((item, i) => (
              <Card
                key={`profile-artist-${item.browseId ?? i}`}
                item={item}
                size="medium"
                onClick={onItemClick}
                onContextMenu={onContextMenu}
              />
            ))}
          </ScrollRow>
        </div>
      )}

      {/* Empty state if nothing at all */}
      {playlistItems.length === 0 && recentItems.length === 0 && followedArtists.length === 0 && (
        <div className="main-content__empty-feed">
          <p className="main-content__empty-text">No profile data found</p>
          <p className="main-content__empty-hint">
            Sign in and start listening to build your profile
          </p>
        </div>
      )}
    </>
  )
}

// ─── Profile Playlist Card ───────────────────────────────────────────────────

interface ProfilePlaylistCardProps {
  item: HomeItem
  playlist?: PlaylistSummary
  trackCount?: number
  onClick: (item: HomeItem) => void
  onPlaylistContextMenu?: (e: React.MouseEvent, playlist: PlaylistSummary) => void
}

const ProfilePlaylistCard: React.FC<ProfilePlaylistCardProps> = ({ item, playlist, trackCount, onClick, onPlaylistContextMenu }) => {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = item.thumbnail && !imgFailed

  return (
    <button
      className="profile-playlist-card"
      onClick={() => onClick(item)}
      onContextMenu={onPlaylistContextMenu && playlist ? (e) => { e.preventDefault(); onPlaylistContextMenu(e, playlist) } : undefined}
      title={item.title}
    >
      <div className="profile-playlist-card__art">
        {showImage ? (
          <img
            src={item.thumbnail}
            alt={item.title}
            loading="lazy"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="profile-playlist-card__art-empty">
            <Music size={32} strokeWidth={1.2} color="var(--luna-text-disabled)" />
          </div>
        )}
        <div className="profile-playlist-card__play-overlay">
          <Play size={24} strokeWidth={2.5} fill="currentColor" />
        </div>
      </div>
      <span className="profile-playlist-card__name">{item.title}</span>
      {trackCount != null && (
        <span className="profile-playlist-card__count">
          {trackCount} track{trackCount !== 1 ? 's' : ''}
        </span>
      )}
    </button>
  )
}

// ─── Search Top Result helpers ────────────────────────────────────────────────

type TopResultType = 'artist' | 'album' | 'song'
interface TopResult {
  type: TopResultType
  item: HomeItem | Track
  /** index inside its original array so we can exclude it below */
  index: number
}

function getTopResult(query: string, results: SearchResults): TopResult | null {
  const q = query.toLowerCase().trim()
  if (!q) return null

  // Artist match: name contains query OR query contains name
  if (results.artists.length > 0) {
    const idx = results.artists.findIndex((a) => {
      const name = a.title.toLowerCase()
      return name.includes(q) || q.includes(name)
    })
    if (idx !== -1) return { type: 'artist', item: results.artists[idx], index: idx }
  }

  // Album match: bidirectional (same logic as artist)
  if (results.albums.length > 0) {
    const idx = results.albums.findIndex((a) => {
      const name = a.title.toLowerCase()
      return name.includes(q) || q.includes(name)
    })
    if (idx !== -1) return { type: 'album', item: results.albums[idx], index: idx }
  }

  // Fallback: first song
  if (results.songs.length > 0) {
    return { type: 'song', item: results.songs[0], index: 0 }
  }

  return null
}

// ─── Top Result Card ──────────────────────────────────────────────────────────

interface TopResultCardProps {
  type: TopResultType
  item: HomeItem | Track
  onItemClick: (item: HomeItem) => void
  onTrackPlay: (track: Track) => void
}

const TopResultCard: React.FC<TopResultCardProps> = ({ type, item, onItemClick, onTrackPlay }) => {
  const [imgFailed, setImgFailed] = useState(false)

  const thumbnail = (item as HomeItem).thumbnail ?? (item as Track).thumbnail
  const title = (item as HomeItem).title ?? (item as Track).title
  const subtitle =
    type === 'artist'
      ? 'Artist'
      : type === 'album'
      ? (item as HomeItem).subtitle || 'Album'
      : (item as Track).artist || ''

  const isCircle = type === 'artist'

  const handleClick = () => {
    if (type === 'song') {
      onTrackPlay(item as Track)
    } else {
      onItemClick(item as HomeItem)
    }
  }

  const badgeLabel = type === 'artist' ? 'Artist' : type === 'album' ? 'Album' : 'Song'

  return (
    <button className="search-top-card" onClick={handleClick} title={title}>
      <div className={`search-top-card__art${isCircle ? ' search-top-card__art--circle' : ''}`}>
        {thumbnail && !imgFailed ? (
          <img
            className="search-top-card__img"
            src={thumbnail}
            alt={title}
            loading="lazy"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="search-top-card__img-empty">
            {type === 'artist'
              ? <User size={28} strokeWidth={1.5} color="var(--luna-text-disabled)" />
              : <Music size={28} strokeWidth={1.5} color="var(--luna-text-disabled)" />
            }
          </div>
        )}
      </div>
      <div className="search-top-card__meta">
        <span className="search-top-card__badge">{badgeLabel}</span>
        <span className="search-top-card__title">{title}</span>
        {subtitle && <span className="search-top-card__sub">{subtitle}</span>}
      </div>
    </button>
  )
}

// ─── Search Results View ──────────────────────────────────────────────────────

interface SearchResultsViewProps {
  query: string
  results: SearchResults | null
  isLoading: boolean
  onItemClick: (item: HomeItem) => void
  onTrackPlay: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
}

const SearchResultsView: React.FC<SearchResultsViewProps> = ({
  query,
  results,
  isLoading,
  onItemClick,
  onTrackPlay,
  onContextMenu,
}) => {
  if (!query) {
    return (
      <div className="main-content__hero">
        <h1 className="main-content__greeting">Search</h1>
        <p className="main-content__subtitle">Type something to search</p>
      </div>
    )
  }

  if (isLoading) {
    return (
      <>
        <div className="main-content__hero">
          <h1 className="main-content__greeting">Searching…</h1>
          <p className="main-content__subtitle">"{query}"</p>
        </div>
        <div className="search-loading">
          <div className="search-loading__spinner" aria-label="Searching" />
          <p className="search-loading__text">Finding results</p>
        </div>
      </>
    )
  }

  if (!results) return null

  const hasResults =
    results.songs.length > 0 ||
    results.albums.length > 0 ||
    results.playlists.length > 0 ||
    results.artists.length > 0

  const topResult = hasResults ? getTopResult(query, results) : null

  // Exclude the top result item from its section to avoid duplicates
  const displayedArtists = topResult?.type === 'artist'
    ? results.artists.filter((_, i) => i !== topResult.index)
    : results.artists

  const displayedAlbums = topResult?.type === 'album'
    ? results.albums.filter((_, i) => i !== topResult.index)
    : results.albums

  const displayedSongs = topResult?.type === 'song'
    ? results.songs.slice(1, 15)
    : results.songs.slice(0, 15)

  return (
    <>
      <div className="main-content__hero">
        <h1 className="main-content__greeting">
          {hasResults ? 'Results' : 'No results'}
        </h1>
        <p className="main-content__subtitle">"{query}"</p>
      </div>

      {!hasResults && (
        <div className="main-content__empty-feed">
          <p className="main-content__empty-text">Nothing found</p>
          <p className="main-content__empty-hint">Try a different search term</p>
        </div>
      )}

      {/* Top result + songs — two-column row */}
      {topResult && (
        <div className="main-content__section">
          <div className="search-top-row">
            {/* Left: featured top result card */}
            <div>
              <h2 className="main-content__section-title">Top Result</h2>
              <TopResultCard
                type={topResult.type}
                item={topResult.item}
                onItemClick={onItemClick}
                onTrackPlay={onTrackPlay}
              />
            </div>

            {/* Right: songs list */}
            {results.songs.length > 0 && (
              <div>
                <h2 className="main-content__section-title">Songs</h2>
                <div className="search-top-songs">
                  {displayedSongs.map((track, i) => (
                    <SearchTrackRow
                      key={`song-${track.videoId}-${i}`}
                      track={track}
                      index={topResult.type === 'song' ? i + 2 : i + 1}
                      onClick={onTrackPlay}
                      onContextMenu={onContextMenu}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Albums — card grid */}
      {displayedAlbums.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Albums</h2>
          <div className="search-cards">
            {displayedAlbums.map((item, i) => (
              <LibraryCard key={`album-${i}`} item={item} onClick={onItemClick} />
            ))}
          </div>
        </div>
      )}

      {/* Artists — card grid */}
      {displayedArtists.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Artists</h2>
          <div className="search-cards">
            {displayedArtists.map((item, i) => (
              <LibraryCard key={`artist-${i}`} item={item} onClick={onItemClick} />
            ))}
          </div>
        </div>
      )}

      {/* Playlists — card grid */}
      {results.playlists.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Playlists</h2>
          <div className="search-cards">
            {results.playlists.map((item, i) => (
              <LibraryCard key={`playlist-${i}`} item={item} onClick={onItemClick} />
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// ─── Search Track Row ─────────────────────────────────────────────────────────

interface SearchTrackRowProps {
  track: Track
  index: number
  onClick: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
}

const SearchTrackRow: React.FC<SearchTrackRowProps> = ({ track, index, onClick, onContextMenu }) => {
  const [isHovered, setIsHovered] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  return (
    <button
      className="search-track-row"
      onClick={() => onClick(track)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, track) } : undefined}
      title={`${track.title}${track.artist ? ` — ${track.artist}` : ''}`}
    >
      <span className="search-track-row__num">
        {isHovered
          ? <Play size={14} strokeWidth={2.5} fill="currentColor" />
          : index}
      </span>
      <div className="search-track-row__thumb-wrap">
        {track.thumbnail && !imgFailed ? (
          <img
            className="search-track-row__thumb"
            src={track.thumbnail}
            alt=""
            width={40}
            height={40}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="search-track-row__thumb-empty">
            <Music size={16} strokeWidth={1.5} color="var(--luna-text-disabled)" />
          </div>
        )}
      </div>
      <div className="search-track-row__info">
        <span className="search-track-row__title">{track.title}</span>
        {track.artist && (
          <span className="search-track-row__artist">{track.artist}</span>
        )}
      </div>
      <span className="search-track-row__duration">
        {formatDuration(track.duration)}
      </span>
    </button>
  )
}

// ─── Duration formatter ───────────────────────────────────────────────────────

function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return ''
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

// ─── Artist Song Row ──────────────────────────────────────────────────────────

interface ArtistSongRowProps {
  song: ArtistSong
  index: number
  onClick: (song: ArtistSong) => void
  onContextMenu?: (e: React.MouseEvent, song: ArtistSong) => void
}

const ArtistSongRow: React.FC<ArtistSongRowProps> = ({ song, index, onClick, onContextMenu }) => {
  const [isHovered, setIsHovered] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  return (
    <button
      className="search-track-row"
      onClick={() => onClick(song)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, song) } : undefined}
      title={`${song.title}${song.artist ? ` — ${song.artist}` : ''}`}
    >
      <span className="search-track-row__num">
        {isHovered
          ? <Play size={14} strokeWidth={2.5} fill="currentColor" />
          : index}
      </span>
      <div className="search-track-row__thumb-wrap">
        {song.thumbnail && !imgFailed ? (
          <img
            className="search-track-row__thumb"
            src={song.thumbnail}
            alt=""
            width={40}
            height={40}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="search-track-row__thumb-empty">
            <Music size={16} strokeWidth={1.5} color="var(--luna-text-disabled)" />
          </div>
        )}
      </div>
      <div className="search-track-row__info">
        <span className="search-track-row__title">{song.title}</span>
        {song.album && (
          <span className="search-track-row__artist">{song.album}</span>
        )}
      </div>
      <span className="search-track-row__duration">
        {formatDuration(song.duration)}
      </span>
    </button>
  )
}

// ─── Artist View ─────────────────────────────────────────────────────────────

interface ArtistViewProps {
  artist: ArtistDetail
  onBack: () => void
  onItemClick: (item: HomeItem) => void
  onSongPlay: (song: ArtistSong) => void
  onContextMenu?: (e: React.MouseEvent, song: ArtistSong) => void
}

const ArtistView: React.FC<ArtistViewProps> = ({ artist, onBack, onItemClick, onSongPlay, onContextMenu }) => {
  const [bannerFailed, setBannerFailed] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)

  // Hero img: prefer banner (wide), fall back to thumbnail, then gradient
  const heroBgSrc = !bannerFailed && artist.banner
    ? artist.banner
    : (!thumbFailed && artist.thumbnail ? artist.thumbnail : null)

  return (
    <div className="artist-view">
      {/* Back button */}
      <button className="browse-detail__back" onClick={onBack} aria-label="Go back">
        <ChevronLeft size={16} strokeWidth={2.5} />
        <span>Back</span>
      </button>

      {/* Hero — full-width rectangular with name overlaid */}
      <div className="artist-hero">
        {heroBgSrc ? (
          <img
            key={heroBgSrc}
            className="artist-hero__bg"
            src={heroBgSrc}
            alt=""
            draggable={false}
            onError={() => {
              if (!bannerFailed && artist.banner && heroBgSrc === artist.banner) {
                setBannerFailed(true)   // try thumbnail next
              } else {
                setThumbFailed(true)    // both failed → show gradient
              }
            }}
          />
        ) : (
          <div className="artist-hero__bg-fallback">
            <User size={64} strokeWidth={1} color="rgba(255,255,255,0.12)" />
          </div>
        )}
        <div className="artist-hero__overlay" />
        <div className="artist-hero__content">
          <h1 className="artist-hero__name">{artist.name}</h1>
          {artist.subscribers && (
            <p className="artist-hero__subscribers">{artist.subscribers}</p>
          )}
        </div>
      </div>

      {/* Popular Songs */}
      {artist.songs.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Popular songs</h2>
          <div className="search-songs">
            {artist.songs.map((song, i) => (
              <ArtistSongRow
                key={`artist-song-${song.videoId}-${i}`}
                song={song}
                index={i + 1}
                onClick={onSongPlay}
                onContextMenu={onContextMenu}
              />
            ))}
          </div>
        </div>
      )}

      {/* Albums */}
      {artist.albums.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Albums</h2>
          <ScrollRow>
            {artist.albums.map((item, i) => (
              <Card key={`artist-album-${i}`} item={item} size="medium" onClick={onItemClick} />
            ))}
          </ScrollRow>
        </div>
      )}

      {/* Singles & EPs */}
      {artist.singles.length > 0 && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">Singles & EPs</h2>
          <ScrollRow>
            {artist.singles.map((item, i) => (
              <Card key={`artist-single-${i}`} item={item} size="medium" onClick={onItemClick} />
            ))}
          </ScrollRow>
        </div>
      )}

      {/* About */}
      {artist.description && (
        <div className="main-content__section">
          <h2 className="main-content__section-title">About</h2>
          <p className="artist-about">{artist.description}</p>
        </div>
      )}
    </div>
  )
}

// ─── Artist Skeleton ─────────────────────────────────────────────────────────

const ArtistSkeleton: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="artist-view">
    <button className="browse-detail__back" onClick={onBack} aria-label="Go back">
      <ChevronLeft size={16} strokeWidth={2.5} />
      <span>Back</span>
    </button>

    {/* Hero skeleton */}
    <div className="artist-hero">
      <div className="artist-hero__banner skeleton-block" style={{ height: 200 }} />
      <div className="artist-hero__identity">
        <div className="artist-hero__avatar skeleton-block" style={{ borderRadius: '50%' }} />
        <div className="artist-hero__meta">
          <div className="skeleton-line" style={{ width: 200, height: 32, marginBottom: 8 }} />
          <div className="skeleton-line" style={{ width: 120, height: 14 }} />
        </div>
      </div>
    </div>

    {/* Songs skeleton */}
    <div className="main-content__section">
      <div className="skeleton-line" style={{ width: 140, height: 18, marginBottom: 16 }} />
      <div className="search-songs">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="search-track-row" style={{ pointerEvents: 'none' }}>
            <div className="skeleton-line" style={{ width: 16, height: 13 }} />
            <div className="skeleton-block" style={{ width: 40, height: 40, borderRadius: 4, flexShrink: 0 }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <div className="skeleton-line" style={{ width: `${50 + (i % 3) * 15}%`, height: 14 }} />
              <div className="skeleton-line" style={{ width: `${30 + (i % 4) * 10}%`, height: 12 }} />
            </div>
            <div className="skeleton-line" style={{ width: 32, height: 13 }} />
          </div>
        ))}
      </div>
    </div>
  </div>
)

// ─── Browse Detail Skeleton ───────────────────────────────────────────────────

const BROWSE_SKELETON_ROWS = 6

const BrowseDetailSkeleton: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="browse-detail">
    <button className="browse-detail__back" onClick={onBack} aria-label="Go back">
      <ChevronLeft size={16} strokeWidth={2.5} />
      <span>Back</span>
    </button>

    <div className="browse-detail__hero-row">
      <div className="skeleton-block" style={{ width: 220, height: 220, borderRadius: 20, flexShrink: 0 }} />
      <div className="browse-detail__meta">
        <div className="skeleton-line" style={{ width: 260, height: 28, marginBottom: 8 }} />
        <div className="skeleton-line" style={{ width: 140, height: 16, marginBottom: 4 }} />
        <div className="skeleton-line" style={{ width: 100, height: 13, marginBottom: 20 }} />
        <div style={{ display: 'flex', gap: 12 }}>
          <div className="skeleton-block" style={{ width: 100, height: 40, borderRadius: 'var(--luna-radius-full)' }} />
          <div className="skeleton-block" style={{ width: 100, height: 40, borderRadius: 'var(--luna-radius-full)' }} />
        </div>
      </div>
    </div>

    <div className="browse-detail__tracks">
      {Array.from({ length: BROWSE_SKELETON_ROWS }, (_, i) => (
        <div key={i} className="browse-detail__track browse-detail__track--skeleton">
          <div className="skeleton-line" style={{ width: 16, height: 13, marginLeft: 'auto' }} />
          <div className="browse-detail__track-info">
            <div className="skeleton-line" style={{ width: `${55 + (i % 3) * 12}%`, height: 14 }} />
            <div className="skeleton-line" style={{ width: `${30 + (i % 4) * 8}%`, height: 12, marginTop: 4 }} />
          </div>
          <div className="skeleton-line" style={{ width: 32, height: 13 }} />
        </div>
      ))}
    </div>
  </div>
)

// ─── Browse Detail View ───────────────────────────────────────────────────────

interface BrowseDetailViewProps {
  detail: BrowseDetail
  onBack: () => void
  onTrackClick: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
  onPlaylistMenu?: (e: React.MouseEvent) => void
  currentVideoId?: string
}

const BrowseDetailView: React.FC<BrowseDetailViewProps> = ({ detail, onBack, onTrackClick, onContextMenu, onPlaylistMenu, currentVideoId }) => {
  const [artFailed, setArtFailed] = useState(false)
  const palette = useDynamicColor(detail.thumbnail)

  const ambientStyle = useMemo(() => {
    const rgb = palette.vibrantRgb ?? palette.darkMutedRgb
    if (!rgb) return undefined
    const [r, g, b] = rgb
    return {
      background: `radial-gradient(ellipse at top center, rgba(${r}, ${g}, ${b}, 0.25) 0%, rgba(${r}, ${g}, ${b}, 0.08) 50%, transparent 80%)`,
    } as React.CSSProperties
  }, [palette.vibrantRgb, palette.darkMutedRgb])

  const handlePlayAll = useCallback(() => {
    if (detail.tracks.length === 0) return
    const first = detail.tracks[0]
    const playlistId = detail.type === 'playlist'
      ? detail.id.replace(/^VL/, '')
      : detail.playlistId
    window.lunaAPI?.ytm.navigate({ videoId: first.videoId, playlistId })
  }, [detail])

  const handleShuffle = useCallback(() => {
    if (detail.tracks.length === 0) return
    window.lunaAPI?.player.toggleShuffle()
    const first = detail.tracks[0]
    const playlistId = detail.type === 'playlist'
      ? detail.id.replace(/^VL/, '')
      : detail.playlistId
    window.lunaAPI?.ytm.navigate({ videoId: first.videoId, playlistId })
  }, [detail])

  const subLine = [
    detail.year,
    `${detail.trackCount} ${detail.trackCount === 1 ? 'track' : 'tracks'}`,
  ].filter(Boolean).join(' · ')

  const typeBadge = detail.type === 'album' ? 'ALBUM' : 'PLAYLIST'

  return (
    <div className="browse-detail" style={ambientStyle}>
      {/* Back button */}
      <button className="browse-detail__back" onClick={onBack} aria-label="Go back">
        <ChevronLeft size={16} strokeWidth={2.5} />
        <span>Back</span>
      </button>

      {/* ── Hero Row: side-by-side art + meta (Cider layout) ─────────────── */}
      <div className="browse-detail__hero-row">
        {/* Square album art */}
        <div className="browse-detail__art-square">
          {detail.thumbnail && !artFailed ? (
            <img
              src={detail.thumbnail}
              alt={detail.title}
              draggable={false}
              onError={() => setArtFailed(true)}
            />
          ) : (
            <div className="browse-detail__art-empty">
              <Music size={64} strokeWidth={1.2} color="var(--luna-text-disabled)" />
            </div>
          )}
        </div>

        {/* Meta column */}
        <div className="browse-detail__meta">
          <h1 className="browse-detail__title">{detail.title}</h1>
          <div className="browse-detail__artist-row">
            {detail.artist && <span className="browse-detail__artist-name">{detail.artist}</span>}
            <span className="browse-detail__type-badge">{typeBadge}</span>
          </div>
          {subLine && <p className="browse-detail__meta-line">{subLine}</p>}

          {detail.tracks.length > 0 && (
            <div className="browse-detail__btn-row">
              <button className="browse-detail__play-btn" onClick={handlePlayAll}>
                <Play size={16} strokeWidth={2.5} fill="currentColor" />
                <span>Play</span>
              </button>
              <button className="browse-detail__shuffle-btn" onClick={handleShuffle}>
                <Shuffle size={16} strokeWidth={2} />
                <span>Shuffle</span>
              </button>
            </div>
          )}

          <div className="browse-detail__top-actions" style={{ marginTop: 12 }}>
            <button
              className="browse-detail__action-btn"
              onClick={detail.type === 'playlist' && onPlaylistMenu
                ? onPlaylistMenu
                : onContextMenu ? (e) => {
                    if (detail.tracks.length > 0) onContextMenu(e, detail.tracks[0])
                  } : undefined}
              aria-label="More options"
              title="More options"
            >
              <MoreHorizontal size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>

      {/* ── Track list — no column headers (Apple Music style) ─────────────── */}
      <div className="browse-detail__tracks">
        {detail.tracks.length === 0 ? (
          <div className="main-content__empty-feed">
            <p className="main-content__empty-text">No tracks found</p>
            <p className="main-content__empty-hint">
              This {detail.type} may be unavailable or region-locked
            </p>
          </div>
        ) : (
          detail.tracks.map((track, i) => (
            <BrowseTrackRow
              key={`${track.videoId}-${i}`}
              track={track}
              index={i + 1}
              onClick={onTrackClick}
              onContextMenu={onContextMenu}
              isPlaying={!!currentVideoId && track.videoId === currentVideoId}
            />
          ))
        )}
      </div>
    </div>
  )
}

// ─── Browse Track Row ─────────────────────────────────────────────────────────

interface BrowseTrackRowProps {
  track: Track
  index: number
  onClick: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
  isPlaying?: boolean
}

const BrowseTrackRow: React.FC<BrowseTrackRowProps> = ({ track, index, onClick, onContextMenu, isPlaying }) => {
  const [isHovered, setIsHovered] = useState(false)

  return (
    <div
      className={`browse-detail__track${isPlaying ? ' browse-detail__track--playing' : ''}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, track) } : undefined}
      title={`${track.title}${track.artist ? ` — ${track.artist}` : ''}`}
    >
      <span
        className="browse-detail__track-num"
        onClick={() => onClick(track)}
        role="button"
        tabIndex={0}
      >
        {isPlaying && !isHovered ? (
          <span className="browse-detail__visualizer">
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
          </span>
        ) : isHovered
          ? <Play size={14} strokeWidth={2.5} fill="currentColor" />
          : index}
      </span>

      <div className="browse-detail__track-info" onClick={() => onClick(track)} role="button" tabIndex={0}>
        <span className="browse-detail__track-title">{track.title}</span>
        {track.artist && (
          <span className="browse-detail__track-artist">{track.artist}</span>
        )}
      </div>

      <span className="browse-detail__track-duration">
        {formatDuration(track.duration)}
      </span>

      <button
        className="browse-detail__track-add"
        onClick={onContextMenu ? (e) => { e.stopPropagation(); onContextMenu(e, track) } : undefined}
        aria-label="Add to playlist"
        title="Add to playlist"
        tabIndex={-1}
      >
        <Plus size={16} strokeWidth={2} />
      </button>
    </div>
  )
}

// ─── Playlist Detail Skeleton ─────────────────────────────────────────────────

const SKELETON_TRACK_COUNT = 10

const PlaylistDetailSkeleton: React.FC = () => (
  <div className="playlist-detail">
    <div className="playlist-detail__hero">
      <div className="playlist-detail__art-wrap skeleton-block" />
      <div className="playlist-detail__overlay" style={{ position: 'relative', background: 'none' }}>
        <div className="skeleton-line" style={{ width: 240, height: 28, marginBottom: 8 }} />
        <div className="skeleton-line" style={{ width: 80, height: 13, marginBottom: 12 }} />
        <div style={{ display: 'flex', gap: 12, width: '100%', maxWidth: 360 }}>
          <div className="skeleton-block" style={{ flex: 1, height: 48, borderRadius: 'var(--luna-radius-full)' }} />
          <div className="skeleton-block" style={{ flex: 1, height: 48, borderRadius: 'var(--luna-radius-full)' }} />
        </div>
      </div>
    </div>

    <div className="playlist-detail__tracks">
      {Array.from({ length: SKELETON_TRACK_COUNT }, (_, i) => (
        <div key={i} className="playlist-detail__track playlist-detail__track--skeleton">
          <div className="skeleton-line" style={{ width: 16, height: 13, marginLeft: 'auto' }} />
          <div className="playlist-detail__track-info">
            <div className="skeleton-line" style={{ width: `${55 + (i % 4) * 10}%`, height: 14 }} />
            <div className="skeleton-line" style={{ width: `${30 + (i % 3) * 8}%`, height: 12, marginTop: 4 }} />
          </div>
          <div className="skeleton-line" style={{ width: 32, height: 13 }} />
        </div>
      ))}
    </div>
  </div>
)

// ─── Playlist Detail View ─────────────────────────────────────────────────────

interface PlaylistDetailViewProps {
  playlist: PlaylistDetail
  onTrackClick: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
  onPlaylistMenu?: (e: React.MouseEvent) => void
  currentVideoId?: string
}

const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({ playlist, onTrackClick, onContextMenu, onPlaylistMenu, currentVideoId }) => {
  const [imgFailed, setImgFailed] = useState(false)
  const palette = useDynamicColor(playlist.thumbnail)

  const ambientStyle = useMemo(() => {
    const rgb = palette.vibrantRgb ?? palette.darkMutedRgb
    if (!rgb) return undefined
    const [r, g, b] = rgb
    return {
      background: `radial-gradient(ellipse at top center, rgba(${r}, ${g}, ${b}, 0.25) 0%, rgba(${r}, ${g}, ${b}, 0.08) 50%, transparent 80%)`,
    } as React.CSSProperties
  }, [palette.vibrantRgb, palette.darkMutedRgb])

  const handlePlayAll = useCallback(() => {
    if (playlist.tracks.length === 0) return
    const first = playlist.tracks[0]
    window.lunaAPI?.ytm.navigate({
      videoId: first.videoId,
      playlistId: playlist.id.replace(/^VL/, ''),
    })
  }, [playlist])

  const handleShuffle = useCallback(() => {
    if (playlist.tracks.length === 0) return
    window.lunaAPI?.player.toggleShuffle()
    const first = playlist.tracks[0]
    window.lunaAPI?.ytm.navigate({
      videoId: first.videoId,
      playlistId: playlist.id.replace(/^VL/, ''),
    })
  }, [playlist])

  const metaLine = `${playlist.trackCount} ${playlist.trackCount === 1 ? 'track' : 'tracks'}`

  return (
    <div className="playlist-detail" style={ambientStyle}>
      {/* ── Hero: full-width art with overlaid meta + buttons ──────────────── */}
      <div className="playlist-detail__hero">
        {/* Top bar: actions — floats over the art */}
        <div className="playlist-detail__top-row">
          <div />
          <div className="playlist-detail__top-actions">
            <button
              className="playlist-detail__action-btn"
              onClick={onPlaylistMenu}
              aria-label="More options"
              title="More options"
            >
              <MoreHorizontal size={18} strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Art — full width, tall rectangle */}
        <div className="playlist-detail__art-wrap">
          {playlist.thumbnail && !imgFailed ? (
            <img
              className="playlist-detail__art"
              src={playlist.thumbnail}
              alt={playlist.title}
              draggable={false}
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div className="playlist-detail__art-empty">
              <Music size={64} strokeWidth={1.2} color="var(--luna-text-disabled)" />
            </div>
          )}
        </div>

        {/* Gradient overlay + meta + buttons — sits on bottom of art */}
        <div className="playlist-detail__overlay">
          <h1 className="playlist-detail__title">{playlist.title}</h1>
          {playlist.author && (
            <p className="playlist-detail__author">{playlist.author}</p>
          )}
          <p className="playlist-detail__meta-line">{metaLine}</p>

          {playlist.tracks.length > 0 && (
            <div className="playlist-detail__btn-row">
              <button className="playlist-detail__play-btn" onClick={handlePlayAll}>
                <Play size={18} strokeWidth={2.5} fill="currentColor" />
                <span>Play</span>
              </button>
              <button className="playlist-detail__shuffle-btn" onClick={handleShuffle}>
                <Shuffle size={18} strokeWidth={2} />
                <span>Shuffle</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Track list — no column headers (Apple Music style) ─────────────── */}
      <div className="playlist-detail__tracks">
        {playlist.tracks.length === 0 ? (
          <div className="main-content__empty-feed">
            <p className="main-content__empty-text">No tracks found</p>
            <p className="main-content__empty-hint">
              This playlist may be empty or unavailable
            </p>
          </div>
        ) : (
          playlist.tracks.map((track, i) => (
            <TrackRow
              key={`${track.videoId}-${i}`}
              track={track}
              index={i + 1}
              onClick={onTrackClick}
              onContextMenu={onContextMenu}
              isPlaying={!!currentVideoId && track.videoId === currentVideoId}
            />
          ))
        )}
      </div>
    </div>
  )
}

// ─── Track Row (sidebar playlists) ───────────────────────────────────────────

interface TrackRowProps {
  track: Track
  index: number
  onClick: (track: Track) => void
  onContextMenu?: (e: React.MouseEvent, track: Track) => void
  isPlaying?: boolean
}

const TrackRow: React.FC<TrackRowProps> = ({ track, index, onClick, onContextMenu, isPlaying }) => {
  const [isHovered, setIsHovered] = useState(false)

  return (
    <div
      className={`playlist-detail__track${isPlaying ? ' playlist-detail__track--playing' : ''}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e, track) } : undefined}
      title={`${track.title}${track.artist ? ` — ${track.artist}` : ''}`}
    >
      <span
        className="playlist-detail__track-num"
        onClick={() => onClick(track)}
        role="button"
        tabIndex={0}
      >
        {isPlaying && !isHovered ? (
          <span className="browse-detail__visualizer">
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
            <span className="browse-detail__visualizer-bar" />
          </span>
        ) : isHovered
          ? <Play size={14} strokeWidth={2.5} fill="currentColor" />
          : index}
      </span>

      <div className="playlist-detail__track-info" onClick={() => onClick(track)} role="button" tabIndex={0}>
        <span className="playlist-detail__track-title">{track.title}</span>
        {track.artist && (
          <span className="playlist-detail__track-artist">{track.artist}</span>
        )}
      </div>

      <span className="playlist-detail__track-duration">
        {formatDuration(track.duration)}
      </span>

      <button
        className="playlist-detail__track-add"
        onClick={onContextMenu ? (e) => { e.stopPropagation(); onContextMenu(e, track) } : undefined}
        aria-label="Add to playlist"
        title="Add to playlist"
        tabIndex={-1}
      >
        <Plus size={16} strokeWidth={2} />
      </button>
    </div>
  )
}

export default MainContent
