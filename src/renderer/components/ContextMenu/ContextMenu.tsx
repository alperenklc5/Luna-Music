import React, { useEffect, useRef, useState, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { Play, Plus, Music2, User, Disc3, ListPlus, Trash2, SkipForward, Heart, ChevronRight, Loader2, Pencil } from 'lucide-react'
import type { PlaylistSummary } from '@shared/types'
import './ContextMenu.css'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ContextMenuItem {
  label?: string
  icon?: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  danger?: boolean
  separator?: true
  hasSubmenu?: boolean        // shows chevron + triggers playlist submenu
  submenuVideoId?: string     // videoId for add-to-playlist submenu
  submenuTrackTitle?: string  // track title for toast notification
}

export interface ContextMenuProps {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
  /** Called when a track is successfully added to a playlist */
  onAddToPlaylistSuccess?: (trackTitle: string, playlistName: string) => void
}

// ─── Icon helper ──────────────────────────────────────────────────────────────

export const CTX_ICONS = {
  play:          <Play size={14} strokeWidth={2} />,
  addQueue:      <ListPlus size={14} strokeWidth={2} />,
  playNext:      <SkipForward size={14} strokeWidth={2} />,
  like:          <Heart size={14} strokeWidth={2} />,
  artist:        <User size={14} strokeWidth={2} />,
  album:         <Disc3 size={14} strokeWidth={2} />,
  addPlaylist:   <Plus size={14} strokeWidth={2} />,
  remove:        <Trash2 size={14} strokeWidth={2} />,
  music:         <Music2 size={14} strokeWidth={2} />,
  edit:          <Pencil size={14} strokeWidth={2} />,
}

// ─── Playlist Submenu ─────────────────────────────────────────────────────────

interface PlaylistSubmenuProps {
  videoId: string
  trackTitle?: string
  parentRect: DOMRect
  onClose: () => void
  onSuccess?: (trackTitle: string, playlistName: string) => void
}

const PlaylistSubmenu: React.FC<PlaylistSubmenuProps> = ({ videoId, trackTitle, parentRect, onClose, onSuccess }) => {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    window.lunaAPI?.data.getPlaylists().then((result) => {
      if (!Array.isArray(result)) { setLoading(false); return }
      setPlaylists(result)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  // Position the submenu to the right of the parent item
  const style = useCallback((): React.CSSProperties => {
    const menuW = 220
    const menuH = Math.min(playlists.length * 40 + 16, 300)
    const spaceRight = window.innerWidth - parentRect.right
    const left = spaceRight >= menuW + 8
      ? parentRect.right + 4
      : parentRect.left - menuW - 4
    const top = Math.min(parentRect.top, window.innerHeight - menuH - 8)
    return { position: 'fixed', left, top, zIndex: 10001 }
  }, [parentRect, playlists.length])

  const handleAdd = useCallback(async (playlistId: string, playlistName: string) => {
    if (adding) return
    setAdding(playlistId)
    console.log('[ContextMenu] addToPlaylist — videoId:', videoId, 'playlistId:', playlistId)
    try {
      const ok = await window.lunaAPI?.data.addToPlaylist(videoId, playlistId)
      console.log('[ContextMenu] addToPlaylist — result:', ok)
      if (ok === true) {
        onSuccess?.(trackTitle ?? '', playlistName)
      }
    } catch (e) {
      console.error('[ContextMenu] addToPlaylist failed', e)
    } finally {
      setAdding(null)
      onClose()
    }
  }, [videoId, trackTitle, adding, onClose, onSuccess])

  return ReactDOM.createPortal(
    <div className="context-menu context-menu--submenu" ref={menuRef} style={style()}>
      {loading ? (
        <div className="context-menu__loading">
          <Loader2 size={14} className="context-menu__spinner" />
          <span>Yükleniyor…</span>
        </div>
      ) : playlists.length === 0 ? (
        <div className="context-menu__loading">
          <span>Playlist bulunamadı</span>
        </div>
      ) : (
        playlists.map((pl) => (
          <button
            key={pl.id}
            className="context-menu__item"
            onClick={() => handleAdd(pl.id.replace(/^VL/, ''), pl.name)}
            disabled={adding === pl.id}
          >
            <span className="context-menu__item-icon">{CTX_ICONS.music}</span>
            <span className="context-menu__item-label">{pl.name}</span>
            {adding === pl.id && <Loader2 size={12} className="context-menu__spinner" />}
          </button>
        ))
      )}
    </div>,
    document.body,
  )
}

// ─── Context Menu ─────────────────────────────────────────────────────────────

const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose, onAddToPlaylistSuccess }) => {
  const menuRef = useRef<HTMLDivElement>(null)
  const [hoveredSubmenuIndex, setHoveredSubmenuIndex] = useState<number | null>(null)
  const [submenuItemRect, setSubmenuItemRect] = useState<DOMRect | null>(null)
  const submenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Auto-position: flip if near screen edge
  const [pos, setPos] = useState({ left: x, top: y })

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    const left = x + rect.width > window.innerWidth - 8 ? x - rect.width : x
    const top = y + rect.height > window.innerHeight - 8 ? y - rect.height : y
    setPos({ left: Math.max(8, left), top: Math.max(8, top) })
  }, [x, y])

  // Close on outside click or Escape.
  // We use .closest('.context-menu') so that clicks inside portal-rendered
  // submenus (which live outside menuRef in the DOM) do NOT close the menu.
  useEffect(() => {
    const handleDown = (e: MouseEvent) => {
      const target = e.target as Element
      if (!target.closest?.('.context-menu')) {
        onClose()
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleDown)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      document.removeEventListener('keydown', handleKey)
    }
  }, [onClose])

  const handleItemMouseEnter = useCallback((index: number, hasSubmenu: boolean, e: React.MouseEvent) => {
    if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current)
    if (hasSubmenu) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      submenuTimerRef.current = setTimeout(() => {
        setHoveredSubmenuIndex(index)
        setSubmenuItemRect(rect)
      }, 120)
    } else {
      setHoveredSubmenuIndex(null)
      setSubmenuItemRect(null)
    }
  }, [])

  const handleItemMouseLeave = useCallback(() => {
    if (submenuTimerRef.current) clearTimeout(submenuTimerRef.current)
  }, [])

  return ReactDOM.createPortal(
    <>
      <div
        className="context-menu"
        ref={menuRef}
        style={{ left: pos.left, top: pos.top }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((item, i) => {
          if (item.separator) {
            return <div key={`sep-${i}`} className="context-menu__separator" />
          }
          return (
            <button
              key={`item-${i}`}
              className={[
                'context-menu__item',
                item.danger ? 'context-menu__item--danger' : '',
                item.disabled ? 'context-menu__item--disabled' : '',
                hoveredSubmenuIndex === i ? 'context-menu__item--active' : '',
              ].join(' ').trim()}
              disabled={item.disabled}
              onClick={() => {
                if (!item.hasSubmenu) {
                  item.onClick?.()
                  onClose()
                }
              }}
              onMouseEnter={(e) => handleItemMouseEnter(i, !!item.hasSubmenu, e)}
              onMouseLeave={handleItemMouseLeave}
            >
              {item.icon && (
                <span className="context-menu__item-icon">{item.icon}</span>
              )}
              <span className="context-menu__item-label">{item.label}</span>
              {item.hasSubmenu && (
                <ChevronRight size={12} className="context-menu__submenu-arrow" />
              )}
            </button>
          )
        })}
      </div>

      {/* Playlist submenu */}
      {hoveredSubmenuIndex !== null && submenuItemRect && (() => {
        const item = items[hoveredSubmenuIndex]
        if (!item?.hasSubmenu || !item.submenuVideoId) return null
        return (
          <PlaylistSubmenu
            key={item.submenuVideoId}
            videoId={item.submenuVideoId}
            trackTitle={item.submenuTrackTitle}
            parentRect={submenuItemRect}
            onClose={onClose}
            onSuccess={onAddToPlaylistSuccess}
          />
        )
      })()}
    </>,
    document.body,
  )
}

export default ContextMenu
