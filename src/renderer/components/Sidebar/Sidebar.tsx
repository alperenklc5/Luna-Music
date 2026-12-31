import React, { useEffect, useState, useCallback, useRef } from 'react'
import { Home, Compass, Library, LogIn, RefreshCw, LogOut, Heart } from 'lucide-react'
import type { PlaylistItem, PlaylistSummary, PlaylistDetail, UserInfo, ViewType } from '@shared/types'
import './Sidebar.css'

interface SidebarProps {
  activeView: ViewType
  onNavigate: (view: ViewType) => void
  onOpenSignIn: () => void
  onPlaylistSelect: (playlist: PlaylistDetail) => void
  /** Fires immediately on click, before data loads — triggers skeleton in MainContent */
  onPlaylistLoadStart: () => void
  /** When true, sidebar is hidden with a smooth transition */
  isCollapsed?: boolean
  /** Increment to force a playlist list re-fetch (e.g. after Favorites creation) */
  refreshKey?: number
}

const NAV_ITEMS: { id: ViewType; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'library', label: 'Library', icon: Library },
]

// localStorage key for persisting user info between sessions / re-mounts
const USER_STORAGE_KEY = 'luna_user_info'

function readStoredUser(): UserInfo {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY)
    if (raw) return JSON.parse(raw) as UserInfo
  } catch { /* ignore */ }
  return { name: '', avatar: '', isSignedIn: false }
}

function writeStoredUser(u: UserInfo): void {
  try {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(u))
  } catch { /* ignore */ }
}

function clearStoredUser(): void {
  try {
    localStorage.removeItem(USER_STORAGE_KEY)
  } catch { /* ignore */ }
}

// ─── Profile Chip ─────────────────────────────────────────────────────────────

interface ProfileChipProps {
  userInfo: UserInfo
  isActive: boolean
  onNavigateProfile: () => void
  onSignOut: () => void
}

const ProfileChip: React.FC<ProfileChipProps> = ({ userInfo, isActive, onNavigateProfile, onSignOut }) => {
  const initials = userInfo.name ? userInfo.name.charAt(0).toUpperCase() : '?'

  return (
    <div className={`profile-chip${isActive ? ' profile-chip--active' : ''}`}>
      <button
        className="profile-chip__main"
        onClick={onNavigateProfile}
        title="View profile"
      >
        {userInfo.avatar ? (
          <img
            className="profile-chip__avatar"
            src={userInfo.avatar}
            alt={userInfo.name}
            width={32}
            height={32}
          />
        ) : (
          <div className="profile-chip__avatar-fallback">{initials}</div>
        )}
        <div className="profile-chip__info">
          <span className="profile-chip__name">{userInfo.name}</span>
          <span className="profile-chip__sub">YouTube Music</span>
        </div>
      </button>
      <button
        className="profile-chip__sign-out"
        onClick={(e) => { e.stopPropagation(); onSignOut() }}
        title="Sign out"
        aria-label="Sign out"
      >
        <LogOut size={16} strokeWidth={2} />
      </button>
    </div>
  )
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onNavigate,
  onOpenSignIn,
  onPlaylistSelect,
  onPlaylistLoadStart,
  isCollapsed = false,
  refreshKey = 0,
}) => {
  // DOM-scraped playlists (legacy fallback)
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([])
  // youtubei.js playlists (preferred)
  const [ytPlaylists, setYtPlaylists] = useState<PlaylistSummary[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)

  // ── User info — single source of truth: youtubei.js ──────────────────────
  // Initialise from localStorage so there is NO flicker between re-mounts.
  const [userInfo, setUserInfo] = useState<UserInfo>(readStoredUser)

  useEffect(() => {
    if (!window.lunaAPI) return

    // ── Legacy DOM playlists (keep as fallback) ──────────────────────────────
    window.lunaAPI.getPlaylists().then(setPlaylists)
    const cleanupPlaylists = window.lunaAPI.onPlaylistsChanged(setPlaylists)

    // ── youtubei.js playlists ────────────────────────────────────────────────
    window.lunaAPI.data.getPlaylists().then((result) => {
      if ('error' in result) {
        console.warn('[Sidebar] data.getPlaylists error:', result.error)
      } else {
        setYtPlaylists(result)
      }
    })
    const cleanupYtPlaylists = window.lunaAPI.onYtPlaylistsUpdated(setYtPlaylists)

    // ── User info: youtubei.js is the ONLY source ────────────────────────────
    // 1. Immediate pull — fast if service is already ready
    window.lunaAPI.data.getUser().then((ytUser) => {
      if (ytUser && (ytUser.name || ytUser.avatar)) {
        const info: UserInfo = {
          name: ytUser.name || '',
          avatar: ytUser.avatar || '',
          isSignedIn: true,
        }
        setUserInfo(info)
        writeStoredUser(info)
      }
    })

    // 2. Push — fires whenever the service (re-)loads user info
    const cleanupYtUser = window.lunaAPI.onYtUserUpdated((ytUser) => {
      if (ytUser && (ytUser.name || ytUser.avatar)) {
        const info: UserInfo = {
          name: ytUser.name || '',
          avatar: ytUser.avatar || '',
          isSignedIn: true,
        }
        setUserInfo(info)
        writeStoredUser(info)
      } else if (ytUser === null) {
        // Explicit sign-out push from the service
        const empty: UserInfo = { name: '', avatar: '', isSignedIn: false }
        setUserInfo(empty)
        clearStoredUser()
      }
    })

    // ── Post-login refresh ───────────────────────────────────────────────────
    const cleanupLoginComplete = window.lunaAPI.onLoginComplete(() => {
      // First attempt after 4s
      setTimeout(() => {
        window.lunaAPI?.getPlaylists().then((result) => {
          setPlaylists(result)
          // If empty, retry once more after 3s (slow connections)
          if (!result || result.length === 0) {
            setTimeout(() => {
              window.lunaAPI?.getPlaylists().then(setPlaylists)
            }, 3000)
          }
        })
      }, 4000)
    })

    return () => {
      cleanupPlaylists()
      cleanupYtPlaylists()
      cleanupYtUser()
      cleanupLoginComplete()
    }
  }, [])

  // ── Re-fetch playlists when refreshKey changes (e.g. Favorites created) ──
  useEffect(() => {
    if (refreshKey === 0) return // skip initial mount
    window.lunaAPI?.data.getPlaylists().then((result) => {
      if (Array.isArray(result)) setYtPlaylists(result)
    })
  }, [refreshKey])

  // ── Sign-out handler ────────────────────────────────────────────────────────
  const handleSignOut = useCallback(() => {
    const empty: UserInfo = { name: '', avatar: '', isSignedIn: false }
    setUserInfo(empty)
    clearStoredUser()
    window.lunaAPI?.auth.signOut()
  }, [])

  // ── Refresh ─────────────────────────────────────────────────────────────────
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true)
    window.lunaAPI?.auth.refresh()
    // User info will arrive via onYtUserUpdated when the service reloads
    setTimeout(() => {
      setIsRefreshing(false)
      window.lunaAPI?.getPlaylists().then(setPlaylists)
    }, 5000)
  }, [])

  // ── Playlist click — fetch content WITHOUT interrupting playback ─────────────
  const handleYtPlaylistClick = useCallback(async (pl: PlaylistSummary) => {
    // Signal loading start → skeleton shows immediately in MainContent
    onPlaylistLoadStart()

    // Switch to detail view — skeleton is already visible
    // Do NOT navigate ytmView — that would stop the currently playing track.
    onNavigate('detail')

    // Fetch the track list and hand it to the App-level state
    try {
      const detail = await (window.lunaAPI?.data.getPlaylist(pl.id) ?? Promise.resolve(null))
      if (detail) {
        onPlaylistSelect(detail)
      } else {
        console.warn('[Sidebar] getPlaylist returned null for', pl.id)
      }
    } catch (e) {
      console.error('[Sidebar] Failed to load playlist detail:', e)
    }
  }, [onNavigate, onPlaylistSelect, onPlaylistLoadStart])

  const handleLegacyPlaylistClick = useCallback((url: string) => {
    window.lunaAPI?.navigation.playUrl(url)
    onNavigate('detail')
  }, [onNavigate])

  const handleNavClick = useCallback((view: ViewType) => {
    // Only switch the React view — do NOT navigate ytmView
    // to avoid stopping the currently playing track.
    onNavigate(view)
  }, [onNavigate])

  // Prefer youtubei.js playlists; fall back to DOM-scraped ones
  const useYtPlaylists = ytPlaylists.length > 0

  return (
    <aside className={`sidebar${isCollapsed ? ' sidebar--collapsed' : ''}`}>
      {/* Primary Navigation */}
      <nav className="sidebar__nav">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`sidebar__nav-item${activeView === id ? ' sidebar__nav-item--active' : ''}`}
            onClick={() => handleNavClick(id)}
            aria-current={activeView === id ? 'page' : undefined}
          >
            {activeView === id && <span className="sidebar__active-bar" />}
            <Icon size={18} strokeWidth={activeView === id ? 2.2 : 2} />
            <span className="sidebar__nav-label">{label}</span>
          </button>
        ))}
      </nav>

      {/* Playlists */}
      <div className="sidebar__section-header">PLAYLISTS</div>

      <div className="sidebar__playlists">
        {useYtPlaylists ? (
          <>
            {ytPlaylists.map((pl, i) => {
              const isFav = pl.name.toLowerCase() === 'favorites' || pl.name.toLowerCase() === 'beğenilenler'
              return (
                <button
                  key={`yt-${pl.id}-${i}`}
                  className={`sidebar__playlist-item${isFav ? ' sidebar__playlist-item--fav' : ''}`}
                  onClick={() => { void handleYtPlaylistClick(pl) }}
                  title={pl.name}
                >
                  {isFav ? (
                    <span className="sidebar__playlist-heart">
                      <Heart size={14} strokeWidth={0} fill="currentColor" />
                    </span>
                  ) : pl.thumbnail ? (
                    <img
                      className="sidebar__playlist-thumb"
                      src={pl.thumbnail}
                      alt=""
                      width={20}
                      height={20}
                      loading="lazy"
                    />
                  ) : (
                    <span className="sidebar__playlist-dot" />
                  )}
                  <span className="sidebar__playlist-name">{pl.name}</span>
                </button>
              )
            })}
          </>
        ) : (
          <>
            {playlists.length === 0 && (
              <div className="sidebar__empty">No playlists found</div>
            )}
            {playlists.map((pl, i) => (
              <button
                key={`dom-${pl.title}-${i}`}
                className="sidebar__playlist-item"
                onClick={() => handleLegacyPlaylistClick(pl.url)}
                title={pl.title}
              >
                {pl.thumbnail ? (
                  <img
                    className="sidebar__playlist-thumb"
                    src={pl.thumbnail}
                    alt=""
                    width={20}
                    height={20}
                    loading="lazy"
                  />
                ) : (
                  <span className="sidebar__playlist-dot" />
                )}
                <span className="sidebar__playlist-name">{pl.title}</span>
              </button>
            ))}
          </>
        )}
      </div>

      {/* Bottom: Profile chip (signed in) or Sign-in area (signed out) */}
      <div className="sidebar__bottom">
        {userInfo.isSignedIn ? (
          <ProfileChip
            userInfo={userInfo}
            isActive={activeView === 'profile'}
            onNavigateProfile={() => onNavigate('profile')}
            onSignOut={handleSignOut}
          />
        ) : (
          <div className="sidebar__auth-area">
            <button
              className="sidebar__sign-in-btn"
              onClick={onOpenSignIn}
            >
              <LogIn size={16} strokeWidth={2} />
              <span>Sign in to YouTube Music</span>
            </button>

            <button
              className={`sidebar__refresh-btn${isRefreshing ? ' sidebar__refresh-btn--spinning' : ''}`}
              onClick={handleRefresh}
              disabled={isRefreshing}
              title="Reload YouTube Music and re-check sign-in status"
            >
              <RefreshCw size={14} strokeWidth={2} />
              <span>{isRefreshing ? 'Checking...' : 'Refresh'}</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}

export default Sidebar
