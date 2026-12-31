import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  Volume2,
  Volume1,
  VolumeX,
  ListMusic,
  Mic2,
  Maximize2,
} from 'lucide-react'
import type { NowPlaying } from '@shared/types'
import './PlayerBar.css'

interface PlayerBarProps {
  nowPlaying: NowPlaying | null
  isQueueOpen: boolean
  isLyricsOpen: boolean
  onToggleQueue: () => void
  onToggleLyrics: () => void
  dynamicColor: string | null
  onOpenNowPlayingFS: () => void
  onArtistClick?: () => void
  onAlbumClick?: () => void
  onTrackContextMenu?: (e: React.MouseEvent) => void
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

const PlayerBar: React.FC<PlayerBarProps> = ({
  nowPlaying,
  isQueueOpen,
  isLyricsOpen,
  onToggleQueue,
  onToggleLyrics,
  dynamicColor,
  onOpenNowPlayingFS,
  onArtistClick,
  onAlbumClick,
  onTrackContextMenu,
}) => {
  const np = nowPlaying
  const isPlaying = np?.isPlaying ?? false
  const duration = np?.duration ?? 0
  const currentTime = np?.currentTime ?? 0
  const progress = duration > 0 ? Math.min(Math.max((currentTime / duration) * 100, 0), 100) : 0

  const [volume, setVolume] = useState(np?.volume ?? 100)
  const [isDraggingProgress, setIsDraggingProgress] = useState(false)
  const [dragProgress, setDragProgress] = useState(0)
  const [isDraggingVolume, setIsDraggingVolume] = useState(false)
  const [dragVolume, setDragVolume] = useState(0)
  const [playBtnScale, setPlayBtnScale] = useState(1)

  const progressBarRef = useRef<HTMLDivElement>(null)
  const volumeBarRef = useRef<HTMLDivElement>(null)
  const prevVolumeRef = useRef(100)

  // Sync volume from NowPlaying
  useEffect(() => {
    if (np?.volume !== undefined && !isDraggingVolume) {
      setVolume(np.volume)
    }
  }, [np?.volume, isDraggingVolume])

  // ── Player Controls ─────────────────────────────────────────────────────

  const handleTogglePlay = useCallback(() => {
    setPlayBtnScale(0.94)
    setTimeout(() => setPlayBtnScale(1), 100)
    window.lunaAPI?.player.togglePlay()
  }, [])

  const handleNext = useCallback(() => window.lunaAPI?.player.next(), [])
  const handlePrev = useCallback(() => window.lunaAPI?.player.previous(), [])
  const handleToggleLike = useCallback(() => window.lunaAPI?.player.toggleLike(), [])
  const handleToggleShuffle = useCallback(() => window.lunaAPI?.player.toggleShuffle(), [])
  const handleToggleRepeat = useCallback(() => window.lunaAPI?.player.toggleRepeat(), [])

  // ── Full-Screen Now Playing ─────────────────────────────────────────────

  const handleOpenFullscreen = useCallback(() => {
    onOpenNowPlayingFS()
  }, [onOpenNowPlayingFS])

  // ── Progress Bar Seek ───────────────────────────────────────────────────

  const calcProgressFromEvent = useCallback((e: MouseEvent | React.MouseEvent): number => {
    if (!progressBarRef.current) return 0
    const rect = progressBarRef.current.getBoundingClientRect()
    if (rect.width === 0) return 0
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    return (x / rect.width) * 100
  }, [])

  const handleProgressMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const pct = calcProgressFromEvent(e)
    setIsDraggingProgress(true)
    setDragProgress(pct)

    const onMove = (ev: MouseEvent): void => {
      const p = calcProgressFromEvent(ev)
      setDragProgress(p)
    }
    const onUp = (ev: MouseEvent): void => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      const p = calcProgressFromEvent(ev)
      setIsDraggingProgress(false)
      if (duration > 0) {
        window.lunaAPI?.player.seekTo((p / 100) * duration)
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [calcProgressFromEvent, duration])

  // ── Volume Slider ───────────────────────────────────────────────────────

  const calcVolumeFromEvent = useCallback((e: MouseEvent | React.MouseEvent): number => {
    if (!volumeBarRef.current) return 0
    const rect = volumeBarRef.current.getBoundingClientRect()
    if (rect.width === 0) return 0
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width))
    return Math.round((x / rect.width) * 100)
  }, [])

  const handleVolumeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const vol = calcVolumeFromEvent(e)
    setIsDraggingVolume(true)
    setDragVolume(vol)
    setVolume(vol)
    window.lunaAPI?.player.setVolume(vol)

    const onMove = (ev: MouseEvent): void => {
      const v = calcVolumeFromEvent(ev)
      setDragVolume(v)
      setVolume(v)
      window.lunaAPI?.player.setVolume(v)
    }
    const onUp = (): void => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      setIsDraggingVolume(false)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [calcVolumeFromEvent])

  const handleVolumeMute = useCallback(() => {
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

  // Volume icon
  const VolumeIcon = volume === 0 ? VolumeX : volume < 34 ? Volume1 : Volume2

  const displayProgress = isDraggingProgress ? dragProgress : progress
  const displayTime = isDraggingProgress && duration > 0
    ? formatTime((dragProgress / 100) * duration)
    : formatTime(currentTime)

  const repeatMode = np?.repeatMode ?? 'none'
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat

  return (
    <div className="player-bar">
      {/* Ambient glow behind player bar — extends gradient upward */}
      {dynamicColor && (
        <div
          className="player-bar__glow"
          style={{
            background: `radial-gradient(ellipse at center top, ${dynamicColor}26, transparent 70%)`,
          }}
        />
      )}

      {/* Left: Album Art + Track Info + Like */}
      <div
        className="player-bar__left"
        onContextMenu={onTrackContextMenu ? (e) => { e.preventDefault(); onTrackContextMenu(e) } : undefined}
      >
        {np?.albumArt ? (
          <img
            className="player-bar__album-art"
            src={np.albumArt}
            alt={np.album || np.title}
            width={56}
            height={56}
            draggable={false}
            onClick={handleOpenFullscreen}
            role="button"
            tabIndex={0}
            aria-label="Open Now Playing"
          />
        ) : (
          <div className="player-bar__album-art-empty" />
        )}

        <div className="player-bar__track-info">
          <span
            className="player-bar__title"
            title={np?.title}
            onClick={np?.title ? onAlbumClick : undefined}
            role={np?.title ? 'button' : undefined}
            tabIndex={np?.title ? 0 : undefined}
            onKeyDown={np?.title ? (e) => { if (e.key === 'Enter') onAlbumClick?.() } : undefined}
          >
            {np?.title || 'No track playing'}
          </span>
          <span
            className="player-bar__artist"
            title={np?.artist}
            onClick={np?.artist ? onArtistClick : undefined}
            role={np?.artist ? 'button' : undefined}
            tabIndex={np?.artist ? 0 : undefined}
            onKeyDown={np?.artist ? (e) => { if (e.key === 'Enter') onArtistClick?.() } : undefined}
          >
            {np?.artist || '\u00A0'}
          </span>
        </div>

        <button
          className={`player-bar__like-btn${np?.isLiked ? ' player-bar__like-btn--liked' : ''}`}
          onClick={handleToggleLike}
          title={np?.isLiked ? 'Unlike' : 'Like'}
          aria-label={np?.isLiked ? 'Unlike track' : 'Like track'}
          aria-pressed={np?.isLiked}
        >
          <Heart
            size={20}
            strokeWidth={2}
            fill={np?.isLiked ? 'currentColor' : 'none'}
          />
        </button>
      </div>

      {/* Center: Controls + Progress */}
      <div className="player-bar__center">
        {/* Controls row */}
        <div className="player-bar__controls">
          <button
            className={`player-bar__ctrl-btn${np?.isShuffled ? ' player-bar__ctrl-btn--active' : ''}`}
            onClick={handleToggleShuffle}
            title="Shuffle"
            aria-label="Toggle shuffle"
            aria-pressed={np?.isShuffled}
          >
            <Shuffle size={16} strokeWidth={2} />
          </button>

          <button
            className="player-bar__ctrl-btn"
            onClick={handlePrev}
            title="Previous"
            aria-label="Previous track"
          >
            <SkipBack size={18} strokeWidth={2} fill="currentColor" />
          </button>

          <button
            className="player-bar__play-btn"
            onClick={handleTogglePlay}
            title={isPlaying ? 'Pause' : 'Play'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            style={{ transform: `scale(${playBtnScale})` }}
          >
            {isPlaying ? (
              <Pause size={24} strokeWidth={0} fill="currentColor" />
            ) : (
              <Play size={24} strokeWidth={0} fill="currentColor" style={{ marginLeft: 2 }} />
            )}
          </button>

          <button
            className="player-bar__ctrl-btn"
            onClick={handleNext}
            title="Next"
            aria-label="Next track"
          >
            <SkipForward size={18} strokeWidth={2} fill="currentColor" />
          </button>

          <button
            className={`player-bar__ctrl-btn${repeatMode !== 'none' ? ' player-bar__ctrl-btn--active' : ''}`}
            onClick={handleToggleRepeat}
            title={`Repeat: ${repeatMode}`}
            aria-label="Toggle repeat"
          >
            <RepeatIcon size={16} strokeWidth={2} />
          </button>
        </div>

        {/* Progress row */}
        <div className="player-bar__progress-row">
          <span className="player-bar__time">{displayTime}</span>

          <div
            ref={progressBarRef}
            className={`player-bar__progress-bar${isDraggingProgress ? ' player-bar__progress-bar--dragging' : ''}`}
            onMouseDown={handleProgressMouseDown}
            onKeyDown={(e) => {
              if (duration <= 0) return
              const step = 5 // seconds
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault()
                const next = Math.min(duration, currentTime + step)
                window.lunaAPI?.player.seekTo(next)
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault()
                const next = Math.max(0, currentTime - step)
                window.lunaAPI?.player.seekTo(next)
              }
            }}
            tabIndex={0}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(displayProgress)}
          >
            <div className="player-bar__progress-track">
              <div
                className="player-bar__progress-fill"
                style={{ width: `${displayProgress}%` }}
              />
              <div
                className="player-bar__progress-handle"
                style={{ left: `${displayProgress}%` }}
              />
            </div>
          </div>

          <span className="player-bar__time">{formatTime(duration)}</span>
        </div>
      </div>

      {/* Right: Queue + Lyrics + Volume + Fullscreen */}
      <div className="player-bar__right">
        <button
          className={`player-bar__ctrl-btn${isQueueOpen ? ' player-bar__ctrl-btn--active' : ''}`}
          onClick={onToggleQueue}
          title="Queue"
          aria-label="Toggle queue"
          aria-pressed={isQueueOpen}
        >
          <ListMusic size={16} strokeWidth={2} />
        </button>

        <button
          className={`player-bar__ctrl-btn${isLyricsOpen ? ' player-bar__ctrl-btn--active' : ''}`}
          onClick={onToggleLyrics}
          title="Lyrics"
          aria-label="Toggle lyrics"
          aria-pressed={isLyricsOpen}
        >
          <Mic2 size={16} strokeWidth={2} />
        </button>

        <div className="player-bar__volume-divider" />

        <button
          className="player-bar__ctrl-btn"
          onClick={handleVolumeMute}
          title={volume === 0 ? 'Unmute' : 'Mute'}
          aria-label={volume === 0 ? 'Unmute' : 'Mute'}
        >
          <VolumeIcon size={16} strokeWidth={2} />
        </button>

        <div
          ref={volumeBarRef}
          className={`player-bar__volume-bar${isDraggingVolume ? ' player-bar__volume-bar--dragging' : ''}`}
          onMouseDown={handleVolumeMouseDown}
          onKeyDown={(e) => {
            const step = 5
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.min(100, volume + step)
              setVolume(next)
              window.lunaAPI?.player.setVolume(next)
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault()
              const next = Math.max(0, volume - step)
              setVolume(next)
              window.lunaAPI?.player.setVolume(next)
            }
          }}
          tabIndex={0}
          role="slider"
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={volume}
        >
          <div className="player-bar__volume-track">
            <div
              className="player-bar__volume-fill"
              style={{ width: `${volume}%` }}
            />
            <div
              className="player-bar__volume-handle"
              style={{ left: `${volume}%` }}
            />
          </div>
        </div>

        <div className="player-bar__volume-divider" />

        <button
          className="player-bar__ctrl-btn"
          onClick={handleOpenFullscreen}
          title="Full screen"
          aria-label="Open full screen now playing"
        >
          <Maximize2 size={16} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}

export default PlayerBar
