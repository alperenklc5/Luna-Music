import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  PictureInPicture2,
  Settings,
  Minus,
  Square,
  X,
  RefreshCw,
} from 'lucide-react'
import './TitleBar.css'

interface TitleBarProps {
  onSearch: (query: string) => void
  onToggleSidebar?: () => void
  /** When true, the back button navigates the React detail view instead of the BrowserView. */
  isOnDetailView?: boolean
  /** Called when back is pressed while on a detail view. */
  onDetailBack?: () => void
  /** Called when the settings gear icon is clicked. */
  onOpenSettings?: () => void
}

const TitleBar: React.FC<TitleBarProps> = ({ onSearch, onToggleSidebar, isOnDetailView = false, onDetailBack, onOpenSettings }) => {
  const [isMaximized, setIsMaximized] = useState(false)
  const [canGoBack, setCanGoBack] = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)
  const [isMiniPlayerOpen, setMiniPlayerOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)

  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!window.lunaAPI) return

    window.lunaAPI.isMaximized().then(setIsMaximized)

    const cleanupMax = window.lunaAPI.onMaximizeChange(setIsMaximized)
    const cleanupNav = window.lunaAPI.onNavigationStateChanged(
      ({ canGoBack: b, canGoForward: f }) => {
        setCanGoBack(b)
        setCanGoForward(f)
      },
    )
    const cleanupMini = window.lunaAPI.miniPlayer.onStateChanged(setMiniPlayerOpen)

    // Ctrl+K global shortcut to focus search
    const handleKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      cleanupMax()
      cleanupNav()
      cleanupMini()
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  // 300ms debounce — fires search while user types (min 1 char)
  useEffect(() => {
    const q = searchValue.trim()
    if (!q) return
    const timer = setTimeout(() => {
      onSearch(q)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchValue, onSearch])

  const handleMinimize = useCallback(() => window.lunaAPI?.minimize(), [])
  const handleMaximize = useCallback(() => window.lunaAPI?.maximize(), [])
  const handleClose = useCallback(() => window.lunaAPI?.close(), [])
  const handleBack = useCallback(() => {
    if (isOnDetailView && onDetailBack) {
      onDetailBack()
    } else {
      window.lunaAPI?.navigation.goBack()
    }
  }, [isOnDetailView, onDetailBack])
  const handleForward = useCallback(() => window.lunaAPI?.navigation.goForward(), [])
  const handleMiniPlayer = useCallback(() => window.lunaAPI?.miniPlayer.toggle(), [])

  // Enter — trigger immediately without waiting for debounce
  const handleSearchSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const q = searchValue.trim()
      if (q) {
        onSearch(q)
        searchInputRef.current?.blur()
        // Keep the query in the box so the user can refine it
      }
    },
    [searchValue, onSearch],
  )

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        setSearchValue('')
        searchInputRef.current?.blur()
      }
    },
    [],
  )

  return (
    <header className="titlebar" aria-label="Luna Music title bar">
      {/* Left: Logo + Nav */}
      <div className="titlebar__left">
        <button
          className="titlebar__brand"
          onClick={onToggleSidebar}
          title="Toggle sidebar"
          aria-label="Toggle sidebar"
        >
          <div className="titlebar__logo" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
              <mask id="titlebar-moon-mask">
                <rect width="32" height="32" fill="white" />
                <circle cx="20" cy="12" r="11" fill="black" />
              </mask>
              <circle cx="16" cy="16" r="13" fill="var(--luna-accent)" mask="url(#titlebar-moon-mask)" />
            </svg>
          </div>
          <span className="titlebar__wordmark">Luna</span>
        </button>

        <div className="titlebar__divider" aria-hidden="true" />

        <button
          className="titlebar__nav-btn"
          onClick={handleBack}
          disabled={!canGoBack && !isOnDetailView}
          title="Back"
          aria-label="Go back"
        >
          <ChevronLeft size={16} strokeWidth={2} />
        </button>

        <button
          className="titlebar__nav-btn"
          onClick={handleForward}
          disabled={!canGoForward}
          title="Forward"
          aria-label="Go forward"
        >
          <ChevronRight size={16} strokeWidth={2} />
        </button>
      </div>

      {/* Center: Search */}
      <div className="titlebar__center">
        <form
          className={`titlebar__search${searchFocused ? ' titlebar__search--focused' : ''}`}
          onSubmit={handleSearchSubmit}
          role="search"
        >
          <Search
            size={14}
            strokeWidth={2}
            className="titlebar__search-icon"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            className="titlebar__search-input"
            type="text"
            placeholder="Search songs, artists, albums..."
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            aria-label="Search"
            autoComplete="off"
            spellCheck={false}
          />
          {!searchFocused && !searchValue && (
            <span className="titlebar__search-shortcut" aria-hidden="true">
              Ctrl+K
            </span>
          )}
        </form>
      </div>

      {/* Right: Refresh + Mini Player + Window Controls */}
      <div className="titlebar__right">
        <button
          className="titlebar__icon-btn"
          onClick={() => window.lunaAPI?.reload()}
          title="Refresh (F5)"
          aria-label="Refresh page"
        >
          <RefreshCw size={16} strokeWidth={2} />
        </button>

        <button
          className={`titlebar__icon-btn${isMiniPlayerOpen ? ' titlebar__icon-btn--active' : ''}`}
          onClick={handleMiniPlayer}
          title={isMiniPlayerOpen ? 'Close Mini Player (Ctrl+M)' : 'Mini Player (Ctrl+M)'}
          aria-label={isMiniPlayerOpen ? 'Close mini player' : 'Open mini player'}
          aria-pressed={isMiniPlayerOpen}
        >
          <PictureInPicture2 size={16} strokeWidth={2} />
        </button>

        <button
          className="titlebar__icon-btn"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Open settings"
        >
          <Settings size={16} strokeWidth={2} />
        </button>

        <div className="titlebar__divider" aria-hidden="true" />

        <div className="titlebar__controls">
          <button
            className="titlebar__win-btn"
            onClick={handleMinimize}
            title="Minimize"
            aria-label="Minimize window"
          >
            <Minus size={16} strokeWidth={1.5} />
          </button>

          <button
            className="titlebar__win-btn"
            onClick={handleMaximize}
            title={isMaximized ? 'Restore' : 'Maximize'}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          >
            {isMaximized ? (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="2.5" y="0.5" width="7" height="7" rx="0.5" stroke="currentColor" strokeWidth="1" />
                <path d="M0.5 2.5H2M0.5 2.5V9.5H7.5V8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
              </svg>
            ) : (
              <Square size={10} strokeWidth={1} />
            )}
          </button>

          <button
            className="titlebar__win-btn titlebar__win-btn--close"
            onClick={handleClose}
            title="Close"
            aria-label="Close window"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </header>
  )
}

export default TitleBar
