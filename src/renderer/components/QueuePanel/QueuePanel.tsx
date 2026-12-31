import React, { useEffect, useState, useCallback, useRef } from 'react'
import { Music, Play, Trash2 } from 'lucide-react'
import type { QueueTrack } from '@shared/types'
import './QueuePanel.css'

interface QueuePanelProps {
  isOpen: boolean
}

interface QueueCtxMenu {
  x: number
  y: number
  index: number
}

const QueuePanel: React.FC<QueuePanelProps> = ({ isOpen }) => {
  const [queue, setQueue] = useState<QueueTrack[]>([])
  const [ctxMenu, setCtxMenu] = useState<QueueCtxMenu | null>(null)
  const ctxRef = useRef<HTMLDivElement>(null)

  // Always listen for queue changes — even when panel is closed.
  // This prevents stale data when the user reopens the panel.
  useEffect(() => {
    if (!window.lunaAPI) return
    window.lunaAPI.getQueue().then(setQueue).catch(() => {})
    return window.lunaAPI.onQueueChanged(setQueue)
  }, [])

  // Re-fetch when panel opens (in case initial fetch was empty)
  useEffect(() => {
    if (isOpen && window.lunaAPI) {
      window.lunaAPI.getQueue().then(setQueue).catch(() => {})
    }
  }, [isOpen])

  // Close context menu on outside click or Escape
  useEffect(() => {
    if (!ctxMenu) return
    const handleDown = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) {
        setCtxMenu(null)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null)
    }
    document.addEventListener('mousedown', handleDown)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      document.removeEventListener('keydown', handleKey)
    }
  }, [ctxMenu])

  const handleSkipTo = useCallback((index: number, title?: string, artist?: string) => {
    window.lunaAPI?.skipToQueueIndex(index, title, artist)
  }, [])

  const handleContextMenu = useCallback((e: React.MouseEvent, index: number) => {
    e.preventDefault()
    e.stopPropagation()
    setCtxMenu({ x: e.clientX, y: e.clientY, index })
  }, [])

  const handleCtxPlay = useCallback(() => {
    if (ctxMenu === null) return
    const track = queue[ctxMenu.index]
    window.lunaAPI?.skipToQueueIndex(ctxMenu.index, track?.title, track?.artist)
    setCtxMenu(null)
  }, [ctxMenu, queue])

  const handleCtxRemove = useCallback(() => {
    if (ctxMenu === null) return
    window.lunaAPI?.removeFromQueue(ctxMenu.index)
    setQueue(prev => prev.filter((_, i) => i !== ctxMenu.index))
    setCtxMenu(null)
  }, [ctxMenu])

  if (!isOpen) return null

  const nowPlayingIndex = queue.findIndex((t) => t.isPlaying)
  const upNext = queue.filter((_, i) => i > nowPlayingIndex)

  return (
    <aside className="queue-panel">
      <div className="queue-panel__header">
        <h3 className="queue-panel__title">Up Next</h3>
        {upNext.length > 0 && (
          <span className="queue-panel__count">{upNext.length} tracks</span>
        )}
      </div>

      {/* Currently playing */}
      {nowPlayingIndex >= 0 && (
        <div className="queue-panel__now-playing">
          <div className="queue-panel__now-accent" />
          <div className="queue-panel__visualizer">
            <span className="queue-panel__visualizer-bar" />
            <span className="queue-panel__visualizer-bar" />
            <span className="queue-panel__visualizer-bar" />
            <span className="queue-panel__visualizer-bar" />
          </div>
          {queue[nowPlayingIndex].albumArt ? (
            <img
              className="queue-panel__item-art"
              src={queue[nowPlayingIndex].albumArt}
              alt=""
              width={40}
              height={40}
              loading="lazy"
            />
          ) : (
            <div className="queue-panel__item-art-empty">
              <Music size={14} strokeWidth={1.5} color="rgba(255,255,255,0.25)" />
            </div>
          )}
          <div className="queue-panel__item-info">
            <span className="queue-panel__item-title queue-panel__item-title--playing">
              {queue[nowPlayingIndex].title}
            </span>
            <span className="queue-panel__item-artist">
              {queue[nowPlayingIndex].artist}
            </span>
          </div>
          <span className="queue-panel__item-duration">
            {queue[nowPlayingIndex].duration}
          </span>
        </div>
      )}

      {/* Queue list */}
      <div className="queue-panel__list">
        {upNext.length === 0 && (
          <div className="queue-panel__empty">
            <p>No upcoming tracks</p>
            <p className="queue-panel__empty-hint">Play a song to see what's next</p>
          </div>
        )}

        {upNext.map((track, i) => {
          const actualIndex = nowPlayingIndex + 1 + i
          return (
            <button
              key={`${track.title}-${i}`}
              className="queue-panel__item"
              onClick={() => handleSkipTo(actualIndex, track.title, track.artist)}
              onContextMenu={(e) => handleContextMenu(e, actualIndex)}
              title={`${track.title} - ${track.artist}`}
            >
              {track.albumArt ? (
                <img
                  className="queue-panel__item-art"
                  src={track.albumArt}
                  alt=""
                  width={40}
                  height={40}
                  loading="lazy"
                />
              ) : (
                <div className="queue-panel__item-art-empty">
              <Music size={14} strokeWidth={1.5} color="rgba(255,255,255,0.25)" />
            </div>
              )}
              <div className="queue-panel__item-info">
                <span className="queue-panel__item-title">{track.title}</span>
                <span className="queue-panel__item-artist">{track.artist}</span>
              </div>
              <span className="queue-panel__item-duration">{track.duration}</span>
            </button>
          )
        })}
      </div>

      {/* Inline context menu */}
      {ctxMenu && (
        <div
          ref={ctxRef}
          className="queue-panel__ctx-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button className="queue-panel__ctx-item" onClick={handleCtxPlay}>
            <Play size={14} strokeWidth={2} />
            <span>Play</span>
          </button>
          <div className="queue-panel__ctx-separator" />
          <button className="queue-panel__ctx-item queue-panel__ctx-item--danger" onClick={handleCtxRemove}>
            <Trash2 size={14} strokeWidth={2} />
            <span>Remove from Queue</span>
          </button>
        </div>
      )}
    </aside>
  )
}

export default QueuePanel
