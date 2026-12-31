import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react'
import { Mic2 } from 'lucide-react'
import type { LyricsLine } from '@shared/types'
import './LyricsPanel.css'

// ─── Debug Logger ────────────────────────────────────────────────────────────
// Her lyrics fonksiyonunu izleyen detaylı debug sistemi.
// Production'da console.debug kullanır (DevTools'ta varsayılan olarak gizli).

const DEBUG = true // geliştirme sırasında true, production'da false
function dbg(tag: string, ...args: unknown[]): void {
  if (!DEBUG) return
  console.debug(`[LyricsDebug][${tag}]`, ...args)
}

interface LyricsPanelProps {
  isOpen: boolean
  videoId?: string
  title?: string
  artist?: string
  currentTime: number
  duration: number
  isPlaying: boolean
  dominantColor?: [number, number, number] | null
}

const LyricsPanel: React.FC<LyricsPanelProps> = ({ isOpen, videoId, title, artist, currentTime, duration, isPlaying, dominantColor }) => {
  const [rawLyrics, setRawLyrics] = useState<LyricsLine[]>([])
  const [lyricsSource, setLyricsSource] = useState<'none' | 'api' | 'dom'>('none')
  const scrollRef = useRef<HTMLDivElement>(null)

  // ── Wall-clock interpolated timer for smooth lyrics sync ─────────────────
  // IPC delivers currentTime ~1s apart. Between ticks we estimate the real
  // playback position using Date.now(). We also add a compensation offset
  // to account for the IPC pipeline latency (preload → main → renderer).
  const LYRICS_OFFSET_SEC = 0.35

  const lastIpcTime = useRef(currentTime)
  const lastIpcWall = useRef(Date.now())
  // Stall detection: eğer art arda 2 IPC tick'te currentTime aynıysa,
  // şarkı durmuş (buffering/stall) demektir → interpolation'ı durdur.
  const prevIpcTime = useRef(currentTime)
  const isStalled = useRef(false)
  // Kaç kez stall tespit edildi (debug)
  const stallCount = useRef(0)

  // ── IPC Tick Handler ─────────────────────────────────────────────────────
  // Her currentTime güncellemesinde çalışır.
  useEffect(() => {
    const prevTime = prevIpcTime.current
    const timeDelta = Math.abs(currentTime - prevTime)

    // Stall detection: currentTime değişmediyse (< 0.1s fark) → stall
    if (timeDelta < 0.1 && isPlaying && currentTime > 0) {
      if (!isStalled.current) {
        isStalled.current = true
        stallCount.current++
        dbg('STALL', `Stall #${stallCount.current} detected — currentTime stuck at ${currentTime.toFixed(2)}s (prev: ${prevTime.toFixed(2)}s)`)
      }
    } else {
      if (isStalled.current) {
        dbg('STALL', `Stall resolved — currentTime moved to ${currentTime.toFixed(2)}s (was stuck at ${prevTime.toFixed(2)}s)`)
      }
      isStalled.current = false
    }

    prevIpcTime.current = currentTime
    lastIpcTime.current = currentTime
    lastIpcWall.current = Date.now()

    dbg('IPC_TICK', `currentTime=${currentTime.toFixed(2)}s, isPlaying=${isPlaying}, isStalled=${isStalled.current}, timeDelta=${timeDelta.toFixed(3)}s`)
  }, [currentTime, isPlaying])

  const [lyricsTime, setLyricsTime] = useState(currentTime)

  // ── Interpolation Timer ─────────────────────────────────────────────────
  // 100ms interval ile wall-clock'a göre position tahmin eder.
  // KRITIK: isStalled=true olduğunda interpolation DURUR.
  useEffect(() => {
    if (!isOpen || !isPlaying) {
      dbg('INTERPOLATION', `Timer inactive — isOpen=${isOpen}, isPlaying=${isPlaying}`)
      return
    }

    dbg('INTERPOLATION', 'Timer started')
    const id = setInterval(() => {
      // Stall durumunda interpolation yapma — lyrics olduğu yerde kalsın
      if (isStalled.current) {
        return
      }

      const elapsed = (Date.now() - lastIpcWall.current) / 1000

      // Güvenlik: elapsed > 3s ise muhtemelen bir sorun var (tab arka plana gitmiş vs)
      // Bu durumda son bilinen IPC time'ı kullan, interpolation yapma
      if (elapsed > 3) {
        dbg('INTERPOLATION', `Excessive elapsed time: ${elapsed.toFixed(1)}s — clamping to lastIpcTime`)
        setLyricsTime(lastIpcTime.current + LYRICS_OFFSET_SEC)
        return
      }

      const newTime = lastIpcTime.current + elapsed + LYRICS_OFFSET_SEC
      setLyricsTime(newTime)
    }, 100)

    return () => {
      dbg('INTERPOLATION', 'Timer stopped')
      clearInterval(id)
    }
  }, [isOpen, isPlaying])

  // ── Pause'da lyrics time'ı sabit tut ─────────────────────────────────────
  useEffect(() => {
    if (!isPlaying) {
      // Pause olduğunda son bilinen currentTime'ı kullan (interpolation değil)
      setLyricsTime(currentTime + LYRICS_OFFSET_SEC)
      dbg('PAUSE', `Paused — lyricsTime locked at ${(currentTime + LYRICS_OFFSET_SEC).toFixed(2)}s`)
    }
  }, [isPlaying, currentTime])

  // Reset on track change
  useEffect(() => {
    dbg('TRACK_CHANGE', `New videoId: ${videoId ?? 'null'} — resetting lyrics state`)
    setLyricsTime(0)
    lastIpcTime.current = 0
    lastIpcWall.current = Date.now()
    prevIpcTime.current = 0
    isStalled.current = false
    stallCount.current = 0
    setLyricsSource('none')
  }, [videoId])

  // ── Pre-fetch lyrics as soon as videoId changes (don't wait for panel) ──
  useEffect(() => {
    if (!videoId || !window.lunaAPI) {
      dbg('FETCH', `Skipping — videoId=${videoId ?? 'null'}, lunaAPI=${!!window.lunaAPI}`)
      return
    }

    dbg('FETCH', `Fetching lyrics for videoId="${videoId}"...`)
    const fetchStart = performance.now()

    setRawLyrics([])
    setLyricsSource('none')

    window.lunaAPI.data.getLyrics(videoId).then((lines) => {
      const elapsed = (performance.now() - fetchStart).toFixed(0)
      const hasSynced = lines.some(l => l.startTimeMs !== undefined && l.startTimeMs > 0)
      dbg('FETCH', `API response in ${elapsed}ms — ${lines.length} lines, synced=${hasSynced}`)

      if (hasSynced) {
        // Synced lyrics debug: log first 5 timestamps
        const timestamps = lines
          .filter(l => l.startTimeMs !== undefined)
          .slice(0, 5)
          .map(l => `${(l.startTimeMs! / 1000).toFixed(2)}s: "${l.text.substring(0, 30)}"`)
        dbg('FETCH', `First synced lines:\n  ${timestamps.join('\n  ')}`)
      }

      if (lines.length > 0) {
        setRawLyrics(lines)
        setLyricsSource('api')
      }
    }).catch((e) => {
      dbg('FETCH', `API error:`, e)
      setRawLyrics([])
    })
  }, [videoId])

  // ── Retry: re-fetch synced lyrics once title/artist are enriched ─────────
  // The initial fetch may return plain-text only because LRCLIB was skipped
  // (empty title/artist at fetch time). When enrichment arrives, retry once.
  const retryDone = useRef(false)

  useEffect(() => {
    // Reset retry flag on track change
    retryDone.current = false
  }, [videoId])

  useEffect(() => {
    if (!videoId || !window.lunaAPI || retryDone.current) return
    if (!title || !artist) return // still no enrichment

    // Only retry if current lyrics are plain-text (no synced timestamps)
    const hasSynced = rawLyrics.some(l => l.startTimeMs !== undefined && l.startTimeMs > 0)
    if (hasSynced) return // already have synced lyrics, no need to retry

    // Only retry if we have some lyrics (plain-text) or none at all from API
    if (lyricsSource !== 'api' && rawLyrics.length > 0) return // DOM lyrics, don't override

    retryDone.current = true
    dbg('RETRY', `Re-fetching lyrics for "${videoId}" — title="${title}", artist="${artist}" now available`)
    const fetchStart = performance.now()

    window.lunaAPI.data.getLyrics(videoId).then((lines) => {
      const elapsed = (performance.now() - fetchStart).toFixed(0)
      const newHasSynced = lines.some(l => l.startTimeMs !== undefined && l.startTimeMs > 0)
      dbg('RETRY', `Response in ${elapsed}ms — ${lines.length} lines, synced=${newHasSynced}`)

      if (newHasSynced && lines.length > 0) {
        dbg('RETRY', `Upgraded to synced lyrics!`)
        setRawLyrics(lines)
        setLyricsSource('api')
      } else if (lines.length > 0 && rawLyrics.length === 0) {
        // At least we got plain-text where we had nothing
        setRawLyrics(lines)
        setLyricsSource('api')
      }
    }).catch((e) => {
      dbg('RETRY', `Re-fetch error:`, e)
    })
  }, [videoId, title, artist, rawLyrics, lyricsSource])

  // Fallback: subscribe to DOM-scraped lyrics push
  useEffect(() => {
    if (!window.lunaAPI) return

    const cleanup = window.lunaAPI.onLyricsChanged((lines) => {
      setRawLyrics((prev) => {
        if (prev.length === 0 && lines.length > 0) {
          dbg('DOM_FALLBACK', `Received ${lines.length} DOM-scraped lines (API had none)`)
          setLyricsSource('dom')
          return lines
        }
        return prev
      })
    })

    if (!videoId) {
      window.lunaAPI.getLyrics().then((lines) => {
        setRawLyrics((prev) => {
          if (prev.length === 0 && lines.length > 0) {
            dbg('DOM_FALLBACK', `Initial DOM lyrics: ${lines.length} lines`)
            setLyricsSource('dom')
            return lines
          }
          return prev
        })
      })
    }

    return cleanup
  }, [videoId])

  // ── Compute active/past from lyricsTime ─────────────────────────────────
  const computedLyrics = useMemo(() => {
    if (rawLyrics.length === 0) return rawLyrics

    // Path A: Synced lyrics — use exact millisecond timestamps
    const hasTiming = rawLyrics.some(
      (l) => l.startTimeMs !== undefined && l.startTimeMs > 0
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

    // Path B: Plain-text lyrics — no timing, show as static text
    return rawLyrics.map((line) => ({ ...line, isActive: false, isPast: false }))
  }, [rawLyrics, lyricsTime])

  // ── Debug: log active line changes ──────────────────────────────────────
  const activeIndex = useMemo(
    () => computedLyrics.findIndex((l) => l.isActive),
    [computedLyrics]
  )

  const prevActiveRef = useRef(-1)

  // ── Auto-scroll to active line ──────────────────────────────────────────
  useEffect(() => {
    if (!scrollRef.current || activeIndex === -1) return
    if (activeIndex === prevActiveRef.current) return

    const prevIdx = prevActiveRef.current
    prevActiveRef.current = activeIndex

    const activeLine = computedLyrics[activeIndex]
    const prevLine = prevIdx >= 0 ? computedLyrics[prevIdx] : null
    dbg('ACTIVE_LINE', `Line ${prevIdx} → ${activeIndex}: "${activeLine?.text?.substring(0, 40)}" @ lyricsTime=${lyricsTime.toFixed(2)}s, startTimeMs=${activeLine?.startTimeMs ?? 'none'}`)

    // Sanity check: eğer 2+ satır birden atlandıysa, potansiyel senkron sorunu
    if (prevIdx >= 0 && activeIndex - prevIdx > 2) {
      dbg('SYNC_WARN', `Jumped ${activeIndex - prevIdx} lines! Possible sync drift. lyricsTime=${lyricsTime.toFixed(2)}s, currentTime=${currentTime.toFixed(2)}s, diff=${(lyricsTime - currentTime).toFixed(2)}s`)
    }

    const lines = scrollRef.current.querySelectorAll('.lyrics-panel__line')
    const activeEl = lines[activeIndex]
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [activeIndex, computedLyrics, lyricsTime, currentTime])

  // ── Debug: periodic sync health check ───────────────────────────────────
  const lastHealthCheck = useRef(0)
  useEffect(() => {
    if (!isOpen || !isPlaying) return
    const now = Date.now()
    if (now - lastHealthCheck.current < 5000) return // 5s'de bir
    lastHealthCheck.current = now

    const drift = lyricsTime - currentTime
    const hasSynced = rawLyrics.some(l => l.startTimeMs !== undefined && l.startTimeMs > 0)
    dbg('HEALTH', [
      `source=${lyricsSource}`,
      `synced=${hasSynced}`,
      `lines=${rawLyrics.length}`,
      `activeIdx=${activeIndex}`,
      `lyricsTime=${lyricsTime.toFixed(2)}s`,
      `currentTime=${currentTime.toFixed(2)}s`,
      `drift=${drift.toFixed(2)}s`,
      `stalls=${stallCount.current}`,
      `isStalled=${isStalled.current}`,
      `duration=${duration.toFixed(1)}s`,
    ].join(', '))

    // Drift alarm: eğer lyrics > 2s ilerdeyse sorun var
    if (Math.abs(drift) > 2 && hasSynced) {
      dbg('DRIFT_ALARM', `Lyrics drift ${drift.toFixed(2)}s! Forcing resync to currentTime=${currentTime.toFixed(2)}s`)
      // Force resync: lyrics time'ı currentTime'a sıfırla
      setLyricsTime(currentTime + LYRICS_OFFSET_SEC)
      lastIpcTime.current = currentTime
      lastIpcWall.current = Date.now()
    }
  }, [isOpen, isPlaying, lyricsTime, currentTime, rawLyrics, lyricsSource, activeIndex, duration])

  if (!isOpen) return null

  // Darken the dominant color for a rich but readable background
  const panelStyle: React.CSSProperties = dominantColor
    ? {
        background: `linear-gradient(180deg, rgba(${Math.round(dominantColor[0] * 0.35)}, ${Math.round(dominantColor[1] * 0.35)}, ${Math.round(dominantColor[2] * 0.35)}, 0.92) 0%, rgba(${Math.round(dominantColor[0] * 0.2)}, ${Math.round(dominantColor[1] * 0.2)}, ${Math.round(dominantColor[2] * 0.2)}, 0.95) 100%)`,
      }
    : {}

  return (
    <aside className="lyrics-panel" style={panelStyle}>
      <div className="lyrics-panel__header">
        <h3 className="lyrics-panel__title">Lyrics</h3>
      </div>

      <div className="lyrics-panel__content" ref={scrollRef}>
        {computedLyrics.length > 0 ? (
          <div className="lyrics-panel__lines">
            {computedLyrics.map((line, i) => (
              <p
                key={i}
                className={[
                  'lyrics-panel__line',
                  line.isActive ? 'lyrics-panel__line--active' : '',
                  line.isPast ? 'lyrics-panel__line--past' : '',
                ].filter(Boolean).join(' ')}
              >
                {line.text || '\u00A0'}
              </p>
            ))}
          </div>
        ) : (
          <div className="lyrics-panel__empty">
            <Mic2 size={32} strokeWidth={1.5} />
            <p>No lyrics available for this track</p>
          </div>
        )}
      </div>
    </aside>
  )
}

export default LyricsPanel
