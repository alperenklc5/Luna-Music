import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import {
  X,
  Minus,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat,
  Repeat1,
  Music,
  ChevronLeft,
  Mic2,
  ListMusic,
  MoreHorizontal,
  Volume2,
  Volume1,
  VolumeX,
  Trash2,
} from 'lucide-react'
import type { NowPlaying, LyricsLine, QueueTrack } from '@shared/types'
import type { DynamicPalette } from '../../hooks/useDynamicColor'
import ContextMenu, { CTX_ICONS, type ContextMenuItem } from '../ContextMenu/ContextMenu'
import './NowPlayingFS.css'

interface NowPlayingFSProps {
  isOpen: boolean
  nowPlaying: NowPlaying | null
  onClose: () => void
  palette: DynamicPalette
  onGoToArtist?: (videoId: string, artistId?: string, artistName?: string) => void
  onGoToAlbum?: (videoId: string, albumBrowseId?: string) => void
  onAddToPlaylistSuccess?: (trackTitle: string, playlistName: string) => void
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function formatRemaining(current: number, total: number): string {
  if (!isFinite(total) || total <= 0) return '-0:00'
  const remaining = Math.max(0, total - current)
  return `-${formatTime(remaining)}`
}

const NowPlayingFS: React.FC<NowPlayingFSProps> = ({
  isOpen,
  nowPlaying,
  onClose,
  palette,
  onGoToArtist,
  onGoToAlbum,
  onAddToPlaylistSuccess,
}) => {
  const np = nowPlaying
  const isPlaying = np?.isPlaying ?? false
  const duration = np?.duration ?? 0
  const currentTime = np?.currentTime ?? 0
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  const [isClosing, setIsClosing] = useState(false)
  const [isVisible, setIsVisible] = useState(false)

  // ── View mode: centered (initial) ↔ expanded (lyrics/queue) ──────────
  const [npfsMode, setNpfsMode] = useState<'centered' | 'expanded'>('centered')
  const [rightPanel, setRightPanel] = useState<'lyrics' | 'queue'>('lyrics')

  // ── Lyrics ────────────────────────────────────────────────────────────
  const [rawLyrics, setRawLyrics] = useState<LyricsLine[]>([])
  const lyricsScrollRef = useRef<HTMLDivElement>(null)

  // Local lyrics timer — updates every 250 ms so lyrics scroll even when
  // the 1-second IPC tick is delayed or React batches the prop update.
  // The ref always holds the latest nowPlaying without stale-closure risk.
  const nowPlayingRef = useRef(nowPlaying)
  useEffect(() => { nowPlayingRef.current = nowPlaying }, [nowPlaying])

  const [lyricsTime, setLyricsTime] = useState(nowPlaying?.currentTime ?? 0)

  // ── Queue ─────────────────────────────────────────────────────────────
  const [queue, setQueue] = useState<QueueTrack[]>([])
  const queueScrollRef = useRef<HTMLDivElement>(null)

  // ── Progress / seek ───────────────────────────────────────────────────
  const [isDragging, setIsDragging] = useState(false)
  const [dragProgress, setDragProgress] = useState(0)
  const progressRef = useRef<HTMLDivElement>(null)

  const [playBtnScale, setPlayBtnScale] = useState(1)

  // ── Context menu ───────────────────────────────────────────────────────
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)

  // ── Volume ────────────────────────────────────────────────────────────
  const [volume, setVolume] = useState(np?.volume ?? 100)
  const [isDraggingVolume, setIsDraggingVolume] = useState(false)
  const prevVolumeRef = useRef(100)

  useEffect(() => {
    if (np?.volume !== undefined && !isDraggingVolume) setVolume(np.volume)
  }, [np?.volume, isDraggingVolume])

  // ── Controls auto-hide ────────────────────────────────────────────────
  const [controlsVisible, setControlsVisible] = useState(true)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const resetHideTimer = useCallback(() => {
    setControlsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3000)
  }, [])

  useEffect(() => {
    if (!isVisible) return
    resetHideTimer()
    window.addEventListener('mousemove', resetHideTimer)
    window.addEventListener('mousedown', resetHideTimer)
    return () => {
      window.removeEventListener('mousemove', resetHideTimer)
      window.removeEventListener('mousedown', resetHideTimer)
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [isVisible, resetHideTimer])

  // ── 250ms local lyrics timer ─────────────────────────────────────────
  // Runs whenever the overlay is visible so scrolling stays smooth even if
  // IPC ticks are delayed.  Reads from the ref so there's no stale closure.

  useEffect(() => {
    if (!isVisible || !isPlaying) return
    const id = setInterval(() => {
      const t = nowPlayingRef.current?.currentTime
      if (t !== undefined) setLyricsTime(t)
    }, 250)
    return () => clearInterval(id)
  }, [isVisible, isPlaying])

  // ── Mount / unmount lifecycle ─────────────────────────────────────────

  useEffect(() => {
    if (isOpen) {
      setIsVisible(true)
      setIsClosing(false)
      setNpfsMode('centered')
      setControlsVisible(true)
    }
  }, [isOpen])

  const handleClose = useCallback(() => {
    setIsClosing(true)
    setTimeout(() => {
      setIsVisible(false)
      setIsClosing(false)
      setRawLyrics([])
      setNpfsMode('centered')
      onClose()
    }, 320)
  }, [onClose])

  // ── Keyboard shortcuts ─────────────────────────────────────────────────

  useEffect(() => {
    if (!isVisible) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (npfsMode === 'expanded') setNpfsMode('centered')
        else handleClose()
        return
      }
      // Space → play/pause (prevent page scroll)
      // Skip if user is interacting with a button or input (e.g. context menu)
      if (e.key === ' ' || e.code === 'Space') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        e.preventDefault()
        window.lunaAPI?.player.playPause()
        return
      }
      // L → toggle lyrics
      if (e.key === 'l' || e.key === 'L') {
        if (npfsMode === 'centered') {
          setNpfsMode('expanded')
          setRightPanel('lyrics')
        } else if (rightPanel === 'lyrics') {
          setNpfsMode('centered')
        } else {
          setRightPanel('lyrics')
        }
        return
      }
      // Q → toggle queue
      if (e.key === 'q' || e.key === 'Q') {
        if (npfsMode === 'centered') {
          setNpfsMode('expanded')
          setRightPanel('queue')
        } else if (rightPanel === 'queue') {
          setNpfsMode('centered')
        } else {
          setRightPanel('queue')
        }
        return
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isVisible, npfsMode, rightPanel, handleClose])

  // ── Lyrics fetch ──────────────────────────────────────────────────────

  useEffect(() => {
    if (!isVisible || !window.lunaAPI) return
    const videoId = np?.videoId
    if (!videoId) { setRawLyrics([]); return }
    setRawLyrics([])
    window.lunaAPI.data.getLyrics(videoId).then((lines) => {
      setRawLyrics(lines)
    }).catch(() => setRawLyrics([]))
  }, [isVisible, np?.videoId])

  // ── Queue fetch & subscription ────────────────────────────────────────

  useEffect(() => {
    if (!isVisible || !window.lunaAPI) return
    window.lunaAPI.getQueue().then(setQueue).catch(() => setQueue([]))
    return window.lunaAPI.onQueueChanged(setQueue)
  }, [isVisible])

  // ── Timed lyrics: compute active/past from lyricsTime ────────────────
  // Uses lyricsTime (local 250ms timer) instead of currentTime (1s IPC prop)
  // so the active line updates smoothly and reliably.

  const computedLyrics = useMemo(() => {
    if (rawLyrics.length === 0) return rawLyrics

    // ── Path A: Synced lyrics — use exact millisecond timestamps ──────────
    const hasTiming = rawLyrics.some(
      l => l.startTimeMs !== undefined && l.startTimeMs > 0
    )
    if (hasTiming) {
      const currentMs = lyricsTime * 1000
      return rawLyrics.map((line, i) => {
        const start = line.startTimeMs ?? 0
        const nextStart = rawLyrics[i + 1]?.startTimeMs ?? Infinity
        return {
          ...line,
          isActive: currentMs >= start && currentMs < nextStart,
          isPast: currentMs >= nextStart,
        }
      })
    }

    // ── Path B: Plain-text lyrics (no timing data) ───────────────────────
    // Without millisecond timestamps we cannot know when each line is sung.
    // Estimating scroll position causes false highlights (wrong line active
    // during intros, breaks, outros). Industry standard (Spotify, Apple Music)
    // is to show unsynced lyrics as readable static text — no highlight, no scroll.
    return rawLyrics.map(line => ({ ...line, isActive: false, isPast: false }))
  }, [rawLyrics, lyricsTime, duration])

  const activeIndex = useMemo(
    () => computedLyrics.findIndex(l => l.isActive),
    [computedLyrics]
  )

  // ── Auto-scroll lyrics ────────────────────────────────────────────────
  // Fires when active line changes OR when the user switches to the lyrics
  // panel (so it scrolls to the correct position immediately on open).

  useEffect(() => {
    const container = lyricsScrollRef.current
    if (!container) return
    if (npfsMode !== 'expanded' || rightPanel !== 'lyrics') return
    const activeEl = container.querySelector<HTMLElement>('.npfs-lyrics__line--active')
    if (!activeEl) return
    // Use manual scrollTop instead of scrollIntoView to prevent parent containers
    // from being scrolled (scrollIntoView can bubble up and shift the entire layout)
    const containerRect = container.getBoundingClientRect()
    const activeRect = activeEl.getBoundingClientRect()
    const targetScroll = container.scrollTop + (activeRect.top - containerRect.top) - (containerRect.height / 2) + (activeRect.height / 2)
    container.scrollTo({ top: targetScroll, behavior: 'smooth' })
  }, [activeIndex, npfsMode, rightPanel])

  // ── Auto-scroll queue to playing track ───────────────────────────────

  useEffect(() => {
    const container = queueScrollRef.current
    if (!container || rightPanel !== 'queue') return
    const playingEl = container.querySelector<HTMLElement>('.npfs-queue__item--playing')
    if (!playingEl) return
    const containerRect = container.getBoundingClientRect()
    const playingRect = playingEl.getBoundingClientRect()
    const targetScroll = container.scrollTop + (playingRect.top - containerRect.top) - (containerRect.height / 2) + (playingRect.height / 2)
    container.scrollTo({ top: targetScroll, behavior: 'smooth' })
  }, [queue, rightPanel])

  // ── Player controls ───────────────────────────────────────────────────

  const handleTogglePlay = useCallback(() => {
    setPlayBtnScale(0.92)
    setTimeout(() => setPlayBtnScale(1), 120)
    window.lunaAPI?.player.togglePlay()
  }, [])

  const handleNext = useCallback(() => window.lunaAPI?.player.next(), [])
  const handlePrev = useCallback(() => window.lunaAPI?.player.previous(), [])
  const handleToggleShuffle = useCallback(() => window.lunaAPI?.player.toggleShuffle(), [])
  const handleToggleRepeat = useCallback(() => window.lunaAPI?.player.toggleRepeat(), [])
  const handleMinimize = useCallback(() => window.lunaAPI?.minimize(), [])

  // ── Mode navigation ───────────────────────────────────────────────────

  const openLyrics = useCallback(() => {
    setRightPanel('lyrics')
    setNpfsMode('expanded')
  }, [])

  const openQueue = useCallback(() => {
    setRightPanel('queue')
    setNpfsMode('expanded')
  }, [])

  const goBack = useCallback(() => setNpfsMode('centered'), [])

  // ── Three-dot menu ────────────────────────────────────────────────────

  const handleMoreClick = useCallback((e: React.MouseEvent) => {
    if (!np) return
    const items: ContextMenuItem[] = []
    if (np.artist || np.artistId) {
      items.push({
        label: 'Go to Artist',
        icon: CTX_ICONS.artist,
        onClick: () => {
          onClose()
          // Delay navigation to ensure overlay is fully unmounted and MainContent is rendered
          setTimeout(() => onGoToArtist?.(np.videoId ?? '', np.artistId, np.artist), 50)
        },
      })
    }
    items.push({
      label: 'Go to Album',
      icon: CTX_ICONS.album,
      onClick: () => {
        onClose()
        setTimeout(() => onGoToAlbum?.(np.videoId ?? '', np.albumBrowseId), 50)
      },
    })
    if (np.videoId) {
      items.push({ separator: true })
      items.push({
        label: 'Add to Playlist',
        icon: CTX_ICONS.addPlaylist,
        hasSubmenu: true,
        submenuVideoId: np.videoId,
        submenuTrackTitle: np.title,
      })
    }
    setCtxMenu({ x: e.clientX, y: e.clientY, items })
  }, [np, onGoToArtist, onGoToAlbum, onClose])

  // ── Volume control ────────────────────────────────────────────────────

  // Track which volume bar element the drag started on
  const activeVolumeEl = useRef<HTMLElement | null>(null)

  const calcVolume = useCallback((e: MouseEvent | React.MouseEvent): number => {
    const el = activeVolumeEl.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    return Math.round((x / rect.width) * 100)
  }, [])

  const handleVolumeDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    activeVolumeEl.current = e.currentTarget as HTMLElement
    const vol = calcVolume(e)
    setVolume(vol)
    setIsDraggingVolume(true)
    window.lunaAPI?.player.setVolume(vol)
    const onMove = (ev: MouseEvent): void => {
      const v = calcVolume(ev)
      setVolume(v)
      window.lunaAPI?.player.setVolume(v)
    }
    const onUp = (ev: MouseEvent): void => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      const v = calcVolume(ev)
      setVolume(v)
      setIsDraggingVolume(false)
      window.lunaAPI?.player.setVolume(v)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [calcVolume])

  const handleMuteToggle = useCallback(() => {
    if (volume > 0) {
      prevVolumeRef.current = volume
      setVolume(0)
      window.lunaAPI?.player.setVolume(0)
    } else {
      const restored = prevVolumeRef.current || 100
      setVolume(restored)
      window.lunaAPI?.player.setVolume(restored)
    }
  }, [volume])

  const VolumeIcon = volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2

  // ── Progress bar seek ─────────────────────────────────────────────────

  const calcProgress = useCallback(
    (e: MouseEvent | React.MouseEvent): number => {
      if (!progressRef.current) return 0
      const rect = progressRef.current.getBoundingClientRect()
      const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
      return (x / rect.width) * 100
    },
    []
  )

  const handleProgressDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const pct = calcProgress(e)
      setIsDragging(true)
      setDragProgress(pct)
      const onMove = (ev: MouseEvent): void => setDragProgress(calcProgress(ev))
      const onUp = (ev: MouseEvent): void => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        const p = calcProgress(ev)
        setIsDragging(false)
        if (duration > 0) window.lunaAPI?.player.seekTo((p / 100) * duration)
      }
      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup', onUp)
    },
    [calcProgress, duration]
  )

  // ── Derived ───────────────────────────────────────────────────────────

  const displayProgress = isDragging ? dragProgress : progress
  const displayTime = isDragging && duration > 0
    ? formatTime((dragProgress / 100) * duration)
    : formatTime(currentTime)
  const displayRemaining = isDragging && duration > 0
    ? formatRemaining((dragProgress / 100) * duration, duration)
    : formatRemaining(currentTime, duration)

  const repeatMode = np?.repeatMode ?? 'none'
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat

  // ── Ambient palette CSS vars ──────────────────────────────────────────

  const ambientStyle = useMemo(() => {
    const r1 = palette.vibrantRgb?.[0] ?? 124
    const g1 = palette.vibrantRgb?.[1] ?? 92
    const b1 = palette.vibrantRgb?.[2] ?? 255
    const r2 = palette.darkMutedRgb?.[0] ?? 80
    const g2 = palette.darkMutedRgb?.[1] ?? 50
    const b2 = palette.darkMutedRgb?.[2] ?? 180
    return {
      '--amb-bg-1': `rgba(${r1}, ${g1}, ${b1}, 0.45)`,
      '--amb-bg-2': `rgba(${r2}, ${g2}, ${b2}, 0.55)`,
    } as React.CSSProperties
  }, [palette.vibrantRgb, palette.darkMutedRgb])

  // ── Art glow ──────────────────────────────────────────────────────────

  const artGlowStyle = useMemo(() => {
    if (palette.vibrantRgb) {
      const [r, g, b] = palette.vibrantRgb
      return {
        boxShadow: [
          `0 0 100px 30px rgba(${r}, ${g}, ${b}, 0.35)`,
          `0 24px 80px rgba(0, 0, 0, 0.55)`,
        ].join(', '),
      }
    }
    return {
      boxShadow: [
        '0 0 100px 30px rgba(124, 92, 255, 0.20)',
        '0 24px 80px rgba(0, 0, 0, 0.55)',
      ].join(', '),
    }
  }, [palette.vibrantRgb])

  const handleQueueContextMenu = useCallback((e: React.MouseEvent, index: number) => {
    e.preventDefault()
    e.stopPropagation()
    const items: ContextMenuItem[] = [
      {
        label: 'Play',
        icon: CTX_ICONS.play,
        onClick: () => {
          const t = queue[index]
          window.lunaAPI?.skipToQueueIndex(index, t?.title, t?.artist)
        },
      },
      { separator: true },
      {
        label: 'Remove from Queue',
        icon: <Trash2 size={14} strokeWidth={2} />,
        danger: true,
        onClick: () => {
          window.lunaAPI?.removeFromQueue(index)
          setQueue(prev => prev.filter((_, i) => i !== index))
        },
      },
    ]
    setCtxMenu({ x: e.clientX, y: e.clientY, items })
  }, [queue])

  if (!isVisible) return null

  // ── Shared sub-components (inline for co-location) ────────────────────

  const artEl = np?.albumArt ? (
    <img
      className="npfs__art"
      src={np.albumArt}
      alt={np.album || np.title}
      draggable={false}
      style={artGlowStyle}
    />
  ) : (
    <div className="npfs__art-empty">
      <Music size={72} strokeWidth={1} color="rgba(255,255,255,0.15)" />
    </div>
  )

  const progressEl = (
    <div
      ref={progressRef}
      className={`npfs__progress${isDragging ? ' npfs__progress--dragging' : ''}`}
      onMouseDown={handleProgressDown}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(displayProgress)}
    >
      <div className="npfs__progress-track">
        <div className="npfs__progress-fill" style={{ width: `${displayProgress}%` }} />
        <div className="npfs__progress-handle" style={{ left: `${displayProgress}%` }} />
      </div>
    </div>
  )

  const timeEl = (
    <div className="npfs__time-row">
      <span className="npfs__time">{displayTime}</span>
      <span className="npfs__time">{displayRemaining}</span>
    </div>
  )

  const controlsEl = (
    <div className="npfs__controls">
      <button className="npfs__ctrl-btn npfs__ctrl-btn--skip" onClick={handlePrev} aria-label="Previous track">
        <SkipBack size={32} strokeWidth={2.5} fill="currentColor" />
      </button>
      <button
        className="npfs__play-btn"
        onClick={handleTogglePlay}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        style={{ transform: `scale(${playBtnScale})` }}
      >
        {isPlaying
          ? <Pause size={44} strokeWidth={0} fill="currentColor" />
          : <Play size={44} strokeWidth={0} fill="currentColor" style={{ marginLeft: 4 }} />
        }
      </button>
      <button className="npfs__ctrl-btn npfs__ctrl-btn--skip" onClick={handleNext} aria-label="Next track">
        <SkipForward size={32} strokeWidth={2.5} fill="currentColor" />
      </button>
    </div>
  )

  const secondaryControlsEl = (
    <div className="npfs__secondary-controls">
      <button
        className={`npfs__secondary-btn${np?.isShuffled ? ' npfs__secondary-btn--active' : ''}`}
        onClick={handleToggleShuffle}
        aria-label="Toggle shuffle"
        aria-pressed={np?.isShuffled}
      >
        <Shuffle size={18} strokeWidth={2} />
      </button>
      <button
        className={`npfs__secondary-btn${repeatMode !== 'none' ? ' npfs__secondary-btn--active' : ''}`}
        onClick={handleToggleRepeat}
        aria-label="Toggle repeat"
      >
        <RepeatIcon size={18} strokeWidth={2} />
      </button>
      <button
        className="npfs__secondary-btn"
        onClick={handleMoreClick}
        aria-label="More options"
        title="More options"
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
    </div>
  )

  const lyricsContent = (
    <div className="npfs__lyrics-area" ref={lyricsScrollRef}>
      {computedLyrics.length > 0 ? (
        <div className="npfs-lyrics__scroll">
          {computedLyrics.map((line, i) => (
            <p
              key={i}
              className={[
                'npfs-lyrics__line',
                line.isActive ? 'npfs-lyrics__line--active' : '',
                line.isPast ? 'npfs-lyrics__line--past' : '',
              ].filter(Boolean).join(' ')}
            >
              {line.text || '\u00A0'}
            </p>
          ))}
        </div>
      ) : (
        <div className="npfs-lyrics__empty">
          <Music size={32} strokeWidth={1.5} color="rgba(255,255,255,0.15)" />
          <p className="npfs-lyrics__empty-text">No lyrics available</p>
          <p className="npfs-lyrics__empty-hint">Lyrics will appear here when available</p>
        </div>
      )}
    </div>
  )

  const queueContent = (
    <div className="npfs__queue-area" ref={queueScrollRef}>
      {queue.length > 0 ? (
        queue.map((track, i) => (
          <div
            key={`q-${i}`}
            className={[
              'npfs-queue__item',
              track.isPlaying ? 'npfs-queue__item--playing' : '',
            ].filter(Boolean).join(' ')}
            onClick={() => window.lunaAPI?.skipToQueueIndex(i, track.title, track.artist)}
            onContextMenu={(e) => handleQueueContextMenu(e, i)}
            title={`${track.title} — ${track.artist}`}
          >
            <span className="npfs-queue__num">
              {track.isPlaying
                ? (
                  <span className="npfs-queue__visualizer">
                    <span className="npfs-queue__visualizer-bar" />
                    <span className="npfs-queue__visualizer-bar" />
                    <span className="npfs-queue__visualizer-bar" />
                    <span className="npfs-queue__visualizer-bar" />
                  </span>
                )
                : i + 1}
            </span>
            {track.albumArt ? (
              <img
                className="npfs-queue__thumb"
                src={track.albumArt}
                alt=""
                width={44}
                height={44}
                loading="lazy"
              />
            ) : (
              <div className="npfs-queue__thumb-empty">
                <Music size={16} strokeWidth={1.5} color="rgba(255,255,255,0.25)" />
              </div>
            )}
            <div className="npfs-queue__info">
              <span className="npfs-queue__title">{track.title}</span>
              <span className="npfs-queue__artist">{track.artist}</span>
            </div>
            <span className="npfs-queue__duration">{track.duration}</span>
          </div>
        ))
      ) : (
        <div className="npfs-lyrics__empty">
          <ListMusic size={32} strokeWidth={1.5} color="rgba(255,255,255,0.15)" />
          <p className="npfs-lyrics__empty-text">Queue is empty</p>
        </div>
      )}
    </div>
  )

  return (
    <div
      className={[
        'npfs',
        isClosing ? 'npfs--closing' : '',
        !controlsVisible ? 'npfs--controls-hidden' : '',
        npfsMode === 'expanded' ? 'npfs--expanded' : '',
      ].filter(Boolean).join(' ')}
      role="dialog"
      aria-label="Now Playing"
      aria-modal="true"
      style={ambientStyle}
    >
      {/* ── Background: Blurred album art ────────────────────────────── */}
      {np?.albumArt && (
        <img
          className="npfs__bg-blur"
          src={np.albumArt}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      )}
      <div className="npfs__overlay" aria-hidden="true" />
      {/* ── Animated ambient gradient layer ──────────────────────────── */}
      <div className="npfs__ambient-layer" aria-hidden="true" />

      {/* ── Top bar — always absolute, overlays content naturally ─────── */}
      <div className="npfs__top-bar">
        {npfsMode === 'expanded' ? (
          <button
            className="npfs__top-btn"
            onClick={goBack}
            aria-label="Back to player"
            title="Back"
          >
            <ChevronLeft size={20} strokeWidth={2} />
          </button>
        ) : (
          <button
            className="npfs__top-btn"
            onClick={handleClose}
            aria-label="Close"
            title="Close"
          >
            <X size={20} strokeWidth={2} />
          </button>
        )}

        {/* Panel tabs — centered in top bar (only in expanded mode) */}
        {npfsMode === 'expanded' && (
          <div className="npfs__panel-tabs">
            <button
              className={`npfs__tab${rightPanel === 'lyrics' ? ' npfs__tab--active' : ''}`}
              onClick={() => setRightPanel('lyrics')}
            >
              <Mic2 size={14} strokeWidth={2} />
              <span>Lyrics</span>
            </button>
            <button
              className={`npfs__tab${rightPanel === 'queue' ? ' npfs__tab--active' : ''}`}
              onClick={() => setRightPanel('queue')}
            >
              <ListMusic size={14} strokeWidth={2} />
              <span>Queue</span>
            </button>
          </div>
        )}

        <button
          className="npfs__top-btn"
          onClick={handleMinimize}
          aria-label="Minimize window"
          title="Minimize"
        >
          <Minus size={20} strokeWidth={2} />
        </button>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          CENTERED MODE — album art + controls + panel toggle pills
      ═══════════════════════════════════════════════════════════════ */}
      {npfsMode === 'centered' && (
        <div className="npfs__centered">
          {/* Album art */}
          <div className="npfs__center-art">
            {artEl}
          </div>

          {/* Track info */}
          <div className="npfs__center-track-info">
            <h2 className="npfs__center-title">{np?.title || 'No track playing'}</h2>
            <p className="npfs__center-artist">{np?.artist || '\u00A0'}</p>
          </div>

          {/* Progress + controls + volume — grouped for hover reveal */}
          <div className={`npfs__media-group${isDraggingVolume ? ' npfs__media-group--vol-dragging' : ''}`}>
            <div className="npfs__center-progress-wrap">
              {progressEl}
              {timeEl}
            </div>

            {controlsEl}

            {/* Volume slider — Apple Music style: quiet speaker left, loud speaker right */}
            <div className="npfs__volume-wrap">
              <button className="npfs__volume-icon" onClick={handleMuteToggle} aria-label="Toggle mute">
                <VolumeIcon size={14} strokeWidth={2} />
              </button>
              <div
                className="npfs__volume-bar"
                onMouseDown={handleVolumeDown}
                role="slider"
                aria-label="Volume"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={volume}
              >
                <div className="npfs__volume-track">
                  <div className="npfs__volume-fill" style={{ width: `${volume}%` }} />
                  <div className="npfs__volume-handle" style={{ left: `${volume}%` }} />
                </div>
              </div>
              <span className="npfs__volume-icon npfs__volume-icon--right" aria-hidden="true">
                <Volume2 size={16} strokeWidth={2} />
              </span>
            </div>
          </div>

          {/* Bottom icons: shuffle, repeat + lyrics/queue pills */}
          <div className="npfs__bottom-row">
            {secondaryControlsEl}
            <div className="npfs__panel-pills">
              <button className="npfs__pill" onClick={openLyrics}>
                <Mic2 size={15} strokeWidth={2} />
                <span>Lyrics</span>
              </button>
              <button className="npfs__pill" onClick={openQueue}>
                <ListMusic size={15} strokeWidth={2} />
                <span>Queue</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          EXPANDED MODE — Full-bleed immersive layout
          Left: album art fills entire half, controls overlaid at bottom
          Right: lyrics/queue on ambient background
          Album art melts into blurred background — no hard edges
      ═══════════════════════════════════════════════════════════════ */}
      {npfsMode === 'expanded' && (
        <div className="npfs__layout">
          {/* Background: ultra-blurred album art — Cider immersive style.
              Extreme blur makes it feel like a color wash, not a photo. */}
          {np?.albumArt && (
            <img
              className="npfs__layout-blur-bg"
              src={np.albumArt}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          )}
          <div className="npfs__layout-dim" aria-hidden="true" />

          {/* FULL-WIDTH crisp album art — fades left→right across the screen.
              Sits behind both panels (z-index 2). No seam possible. */}
          {np?.albumArt && (
            <img
              className="npfs__art-fullwidth"
              src={np.albumArt}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          )}

          {/* LEFT: controls only (art is now a full-width layer behind) */}
          <div className="npfs__left">
            {!np?.albumArt && (
              <div className="npfs__left-art-empty">
                <Music size={72} strokeWidth={1} color="rgba(255,255,255,0.10)" />
              </div>
            )}

            {/* Compact frosted glass control card */}
            <div className="npfs__left-content">
              <div className="npfs__expanded-track-info">
                <h2 className="npfs__card-title">{np?.title || 'No track playing'}</h2>
                <p className="npfs__card-artist">{np?.artist || '\u00A0'}</p>
              </div>
              {progressEl}
              {timeEl}
              <div className="npfs__compact-row">
                <button
                  className={`npfs__compact-btn${np?.isShuffled ? ' npfs__compact-btn--active' : ''}`}
                  onClick={handleToggleShuffle}
                  aria-label="Toggle shuffle"
                >
                  <Shuffle size={14} strokeWidth={2} />
                </button>
                <button className="npfs__compact-btn" onClick={handlePrev} aria-label="Previous">
                  <SkipBack size={17} strokeWidth={2.5} fill="currentColor" />
                </button>
                <button
                  className="npfs__compact-btn npfs__compact-btn--play"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying
                    ? <Pause size={18} strokeWidth={0} fill="currentColor" />
                    : <Play size={18} strokeWidth={0} fill="currentColor" style={{ marginLeft: 2 }} />
                  }
                </button>
                <button className="npfs__compact-btn" onClick={handleNext} aria-label="Next">
                  <SkipForward size={17} strokeWidth={2.5} fill="currentColor" />
                </button>
                <button
                  className={`npfs__compact-btn${repeatMode !== 'none' ? ' npfs__compact-btn--active' : ''}`}
                  onClick={handleToggleRepeat}
                  aria-label="Toggle repeat"
                >
                  <RepeatIcon size={14} strokeWidth={2} />
                </button>
                <button className="npfs__compact-btn" onClick={handleMoreClick} aria-label="More options">
                  <MoreHorizontal size={14} strokeWidth={2} />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: lyrics or queue on ambient background */}
          <div className="npfs__right">
            {rightPanel === 'lyrics' ? lyricsContent : queueContent}
          </div>
        </div>
      )}

      {/* Context Menu */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
          onAddToPlaylistSuccess={onAddToPlaylistSuccess}
        />
      )}
    </div>
  )
}

export default NowPlayingFS
