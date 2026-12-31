import { ipcRenderer } from 'electron'
import type { NowPlaying, PlayerCommand, QueueTrack, PlaylistItem, HomeFeedSection, HomeFeedCard, LyricsLine, UserInfo } from '../shared/types'

// ─── YouTube Music Preload ────────────────────────────────────────────────────
// BrowserView'da çalışır. contextBridge kullanmaz.
// IPC üzerinden main process ile iletişim kurar.

// ─── Log Yardımcısı ───────────────────────────────────────────────────────────

function log(msg: string): void {
  console.log('[Luna YTM]', msg)
  try { ipcRenderer.send('luna:log', msg) } catch { /* noop */ }
}

function logErr(msg: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : String(err ?? '')
  const full = detail ? `${msg}: ${detail}` : msg
  console.error('[Luna YTM]', full)
  try { ipcRenderer.send('luna:log', `ERROR — ${full}`) } catch { /* noop */ }
}

log(`Preload yüklendi — readyState: ${document.readyState}, URL: ${location.href}`)

// ─── InnerTube postMessage Bridge ────────────────────────────────────────────
// WHY THIS EXISTS:
//   With contextIsolation: true, this preload runs in an ISOLATED JS world.
//   Overriding window.fetch here has NO effect on YTM's page-world fetch calls.
//   The real interceptor is injected into the PAGE's JS context via
//   executeJavaScript() in main.ts (see getInnerTubeInjectorScript in innertube.ts).
//   That injected code uses window.postMessage to send data across the context
//   boundary. This listener picks it up and forwards to main process via IPC.

window.addEventListener('message', (event: MessageEvent) => {
  // STEP 4 — log every message that arrives in the preload world
  console.log('[YTM Preload] Received message:', event.data?.__type === '__luna_innertube__' ? 'LUNA' : 'other', '| type field:', event.data?.__type ?? '(none)')
  if (!event.data || event.data.__type !== '__luna_innertube__') return
  const { endpoint, url, data } = event.data as {
    __type: string
    endpoint: string
    url: string
    data: unknown
  }
  log(`[InnerTube/bridge] ${endpoint}`)
  try {
    ipcRenderer.send('innertube:response', { endpoint, url, data })
  } catch (e) {
    logErr('innertube:response IPC gönderilemedi', e)
  }
})

log('[InnerTube] postMessage bridge dinleyicisi kuruldu')

// ─── YTM DOM Selector Tablosu ─────────────────────────────────────────────────

const SEL = {
  title: [
    'ytmusic-player-bar .title.ytmusic-player-bar',
    '.song-title.ytmusic-player-bar',
    'ytmusic-player-bar yt-formatted-string.title',
    '.middle-controls .song-title',
  ],
  artist: [
    // Confirmed working selector from DOM inspection (textContent = artist name directly)
    'ytmusic-player-bar .content-info-wrapper .byline',
    // Fallbacks in case the confirmed selector stops matching after a YTM update
    'ytmusic-player-bar .byline.ytmusic-player-bar',
    'ytmusic-player-bar .content-info-wrapper .byline a',
    '.middle-controls .byline',
    'ytmusic-player-bar yt-formatted-string.byline',
  ],
  album: [
    'ytmusic-player-bar .byline.ytmusic-player-bar a:nth-of-type(2)',
    'ytmusic-player-bar .content-info-wrapper .byline a:nth-child(3)',
    '.middle-controls .byline a:last-of-type',
  ],
  albumArt: [
    'ytmusic-player-bar #song-image yt-img-shadow img',
    'ytmusic-player-bar #song-image ytmusic-thumbnail-renderer img',
    'ytmusic-player-bar #song-image img',
    'ytmusic-player-bar yt-img-shadow img',
    'ytmusic-player-bar ytmusic-thumbnail-renderer img',
    'ytmusic-player-bar img.yt-img-shadow',
    '#song-image yt-img-shadow img',
    '#song-image img',
    'ytmusic-player-bar img.image.ytmusic-thumbnail-renderer',
    'ytmusic-player-bar #thumbnail img',
    '.content-info-wrapper ytmusic-thumbnail-renderer img',
    '.left-controls ytmusic-thumbnail-renderer img',
    '.left-controls img',
  ],
  nextButton: [
    'ytmusic-player-bar .next-button',
    'ytmusic-player-bar ytmusic-player-bar-button.next-button tp-yt-paper-icon-button',
    '.middle-controls .next-button',
  ],
  prevButton: [
    'ytmusic-player-bar .previous-button',
    'ytmusic-player-bar ytmusic-player-bar-button.previous-button tp-yt-paper-icon-button',
    '.middle-controls .previous-button',
  ],
  likeButton: [
    'ytmusic-player-bar ytmusic-like-button-renderer button:first-of-type',
    '#like-button-renderer button:first-of-type',
    'ytmusic-like-button-renderer button[aria-label*="Like"]',
    'ytmusic-like-button-renderer button[aria-label*="Beğen"]',
  ],
  dislikeButton: [
    'ytmusic-player-bar ytmusic-like-button-renderer button:last-of-type',
    '#like-button-renderer button:last-of-type',
    'ytmusic-like-button-renderer button[aria-label*="Dislike"]',
    'ytmusic-like-button-renderer button[aria-label*="Beğenme"]',
  ],
  shuffleButton: [
    'ytmusic-player-bar .shuffle',
    'ytmusic-player-bar tp-yt-paper-icon-button.shuffle',
    '.right-controls .shuffle',
  ],
  repeatButton: [
    'ytmusic-player-bar .repeat',
    'ytmusic-player-bar tp-yt-paper-icon-button.repeat',
    '.right-controls .repeat',
  ],
  playerBar: [
    'ytmusic-player-bar',
    '#player-bar',
  ],
  artistLink: [
    'ytmusic-player-bar .content-info-wrapper .byline a:first-of-type',
    'ytmusic-player-bar .byline.ytmusic-player-bar a:first-of-type',
  ],
  albumLink: [
    'ytmusic-player-bar .byline.ytmusic-player-bar a:nth-of-type(2)',
    'ytmusic-player-bar .content-info-wrapper .byline a:nth-of-type(2)',
    'ytmusic-player-bar .content-info-wrapper .byline a:nth-child(3)',
  ],
  bylineContainer: [
    'ytmusic-player-bar .content-info-wrapper .byline',
    'ytmusic-player-bar .byline.ytmusic-player-bar',
  ],
} as const

// ─── DOM Yardımcılar ──────────────────────────────────────────────────────────

// Selector cache: çalışan selector'ı hatırla, her seferinde tüm listeyi deneme
const _selectorCache = new Map<string, string>()

function qs<T extends Element = Element>(list: readonly string[]): T | null {
  // Cache key: ilk selector'dan türet (liste sabit olduğu için unique)
  const cacheKey = list[0]

  // Önce cache'teki selector'ı dene
  const cached = _selectorCache.get(cacheKey)
  if (cached) {
    try {
      const el = document.querySelector<T>(cached)
      if (el) return el
    } catch { /* cache'teki selector artık geçersiz */ }
    // Cache miss — temizle ve tam arama yap
    _selectorCache.delete(cacheKey)
  }

  // Tam arama: tüm selector'ları dene
  for (const sel of list) {
    try {
      const el = document.querySelector<T>(sel)
      if (el) {
        _selectorCache.set(cacheKey, sel)
        return el
      }
    } catch { /* geçersiz selector */ }
  }
  return null
}

function getText(list: readonly string[]): string {
  return qs(list)?.textContent?.trim() ?? ''
}

// Sayfa navigasyonunda cache'i temizle (YTM DOM yapısı değişebilir)
window.addEventListener('yt-navigate-finish', () => _selectorCache.clear())
window.addEventListener('yt-page-data-updated', () => _selectorCache.clear())

// ─── Byline Parser ────────────────────────────────────────────────────────────
// YTM player bar byline contains anchors for artist(s) and album.
// For tracks with featured artists (e.g. "Travis Scott & The Weeknd • UTOPIA • 2023")
// the album link can be the 3rd or 4th anchor. Positional selectors (nth-of-type)
// break in this case. Instead, scan ALL anchors and match by href pattern:
//   Artist: /channel/UCxxx or /browse/UCxxx
//   Album:  /browse/MPRExxx or /browse/OLAKxxx

interface BylineInfo {
  artistId: string
  albumBrowseId: string
  albumText: string
}

function parseByline(): BylineInfo {
  const result: BylineInfo = { artistId: '', albumBrowseId: '', albumText: '' }
  const byline = qs(SEL.bylineContainer)
  if (!byline) return result

  const anchors = byline.querySelectorAll<HTMLAnchorElement>('a')
  for (const a of anchors) {
    const href = a.href ?? ''
    // First UC match → artist
    if (!result.artistId) {
      const artistMatch = href.match(/\/(channel|browse)\/(UC[^/?#]+)/)
      if (artistMatch) result.artistId = artistMatch[2]
    }
    // First MPRE/OLAK match → album
    if (!result.albumBrowseId) {
      const albumMatch = href.match(/\/browse\/((MPRE|OLAK)[^/?#]+)/)
      if (albumMatch) {
        result.albumBrowseId = albumMatch[1]
        result.albumText = a.textContent?.trim() ?? ''
      }
    }
    if (result.artistId && result.albumBrowseId) break
  }
  return result
}

function getVideo(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>('video')
}

// ─── Albüm Kapağı URL Dönüşümü ────────────────────────────────────────────────

function toHiResUrl(raw: string): string {
  if (!raw || raw.startsWith('data:') || raw.length < 10) return ''

  if (raw.includes('lh3.googleusercontent.com')) {
    const hiRes = raw
      .replace(/=w\d+-h\d+(-[a-z0-9]+)*/gi, '=w500-h500-l90-rj')
      .replace(/=s\d+/gi, '=w500-h500-l90-rj')
    return hiRes
  }

  if (raw.includes('ytimg.com')) {
    return raw
      .replace('/mqdefault.jpg', '/hqdefault.jpg')
      .replace('/sddefault.jpg', '/hqdefault.jpg')
  }

  return raw
}

// ─── Albüm Kapağı Çözümleme ──────────────────────────────────────────────────

let lastLoggedArtSel = ''
let lastArtDiagnosticTime = 0

function resolveAlbumArt(): string {
  for (const sel of SEL.albumArt) {
    let el: HTMLImageElement | null = null
    try {
      el = document.querySelector<HTMLImageElement>(sel)
    } catch { continue }

    if (!el) continue

    const raw = el.src || el.getAttribute('src') || ''
    if (!raw || raw.startsWith('data:') || raw.length < 10) continue

    const hiRes = toHiResUrl(raw)
    if (!hiRes) continue

    if (sel !== lastLoggedArtSel) {
      lastLoggedArtSel = sel
      log(`albumArt seçici: "${sel}"`)
    }

    return hiRes
  }

  if (lastLoggedArtSel !== '__none__') {
    lastLoggedArtSel = '__none__'
    // Rate-limit diagnostic to once per 30s to avoid console spam
    const now = Date.now()
    if (now - lastArtDiagnosticTime > 30_000) {
      lastArtDiagnosticTime = now
      logAlbumArtDiagnostic()
    }
  }

  return ''
}

function logAlbumArtDiagnostic(): void {
  log('─── albumArt tanısı başlıyor ───')

  for (const sel of SEL.albumArt) {
    try {
      const el = document.querySelector(sel)
      log(`  SEL "${sel}": ${el ? 'BULUNDU' : 'yok'}`)
      if (el instanceof HTMLImageElement) {
        log(`    .src="${el.src.substring(0, 80)}"`)
      }
    } catch (e) {
      log(`  SEL "${sel}": HATA — ${e}`)
    }
  }

  const playerBar = qs(SEL.playerBar)
  if (playerBar) {
    const imgs = playerBar.querySelectorAll('img')
    log(`  playerBar içindeki img sayısı: ${imgs.length}`)
    imgs.forEach((img, i) => {
      const parent = img.parentElement?.tagName ?? '?'
      const src = img.src || '(boş)'
      log(`  img[${i}]: <${parent}><img> — src (60 kr): ${src.substring(0, 60)}`)
    })
  }

  log('─── albumArt tanısı bitti ───')
}

function getRepeatMode(): 'none' | 'one' | 'all' {
  const btn = qs(SEL.repeatButton)
  if (!btn) return 'none'

  // Check aria-checked first — more reliable than locale-dependent text
  const checked = btn.getAttribute('aria-checked')
  if (checked === 'true') return 'all'

  // Detect "repeat one" via label text across common locales
  const label = (
    (btn.getAttribute('aria-label') ?? '') +
    (btn.getAttribute('title') ?? '')
  ).toLowerCase()
  // EN: one, TR: bir, FR: un/une, DE: ein, ES: una/uno, PT: um/uma, IT: una/uno
  const repeatOnePatterns = ['one', 'bir', ' un ', 'une', 'ein', 'una', 'uno', ' um ', 'uma', '1回', '한 곡']
  if (repeatOnePatterns.some(p => label.includes(p))) return 'one'

  // If aria-checked is not 'true' and no "one" keyword found, it's none
  return 'none'
}

// ─── NowPlaying Snapshot ──────────────────────────────────────────────────────

// YTM's progress slider (#progress-bar) reports currentTime (value) and
// duration (aria-valuemax) from YTM's own player logic — these are more
// reliable than the <video> element's values which can drift with adaptive
// streaming (MediaSource), causing progress to lag or overshoot.
function getYTMSliderTime(): { currentTime: number; duration: number } | null {
  const slider = document.querySelector<HTMLElement>(
    'ytmusic-player-bar #progress-bar'
  )
  if (!slider) return null
  const cur = parseFloat(slider.getAttribute('value') ?? '')
  const max = parseFloat(slider.getAttribute('aria-valuemax') ?? '')
  if (isNaN(cur) || isNaN(max) || max <= 0) return null
  return { currentTime: cur, duration: max }
}

function snapshot(): NowPlaying {
  const video = getVideo()
  // Extract videoId from the ytmView URL (reliable, always present when a track is playing)
  const videoId = new URLSearchParams(location.search).get('v') ?? ''

  // Parse byline anchors by href pattern (not position) to correctly handle
  // tracks with featured artists like "Travis Scott & The Weeknd • UTOPIA • 2023"
  const byline = parseByline()

  // Prefer YTM slider values over raw video element — they match what YTM
  // actually displays and are immune to adaptive streaming duration drift.
  const sliderTime = getYTMSliderTime()
  const videoDuration = isFinite(video?.duration ?? NaN) ? video!.duration : 0
  const videoCurrentTime = video?.currentTime ?? 0

  const duration = sliderTime?.duration ?? videoDuration
  const currentTime = sliderTime?.currentTime ?? videoCurrentTime

  // For album text: prefer the href-matched album anchor text (reliable),
  // fall back to the old positional selector getText(SEL.album) if needed.
  const albumText = byline.albumText || getText(SEL.album)

  return {
    title:         getText(SEL.title),
    artist:        getText(SEL.artist),
    album:         albumText,
    albumArt:      resolveAlbumArt(),
    duration,
    currentTime,
    isPlaying:     video ? !video.paused : false,
    isLiked:       qs(SEL.likeButton)?.getAttribute('aria-pressed') === 'true',
    repeatMode:    getRepeatMode(),
    isShuffled:    qs(SEL.shuffleButton)?.getAttribute('aria-checked') === 'true',
    volume:        video ? Math.round(video.volume * 100) : 100,
    videoId,
    artistId:      byline.artistId,
    albumBrowseId: byline.albumBrowseId,
  }
}

// ─── Dedup ────────────────────────────────────────────────────────────────────

function makeChangeKey(np: NowPlaying): string {
  return `${np.title}||${np.artist}||${np.albumArt}||${np.isPlaying}||${np.isLiked}||${np.repeatMode}||${np.isShuffled}`
}

let lastChangeKey = ''
let lastSnapshotVideoId = ''


// ─── Player Kontrolleri ───────────────────────────────────────────────────────

const player = {
  play()  { getVideo()?.play()?.catch((e) => log('play() rejected: ' + e)) },
  pause() {
    const v = getVideo()
    if (!v) return
    // Guard: if a play() promise is still pending, pause() would throw.
    // Waiting one microtask tick lets the pending promise settle first.
    Promise.resolve().then(() => v.pause())
  },

  togglePlay() {
    const v = getVideo()
    if (!v) return
    if (v.paused) {
      v.play()?.catch((e) => log('play() rejected: ' + e))
    } else {
      Promise.resolve().then(() => v.pause())
    }
  },

  next() {
    const btn = qs<HTMLElement>(SEL.nextButton)
    if (btn) btn.click()
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', shiftKey: true, bubbles: true }))
  },

  previous() {
    const btn = qs<HTMLElement>(SEL.prevButton)
    if (btn) btn.click()
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', shiftKey: true, bubbles: true }))
  },

  seekTo(seconds: number) {
    const v = getVideo()
    if (!v) return

    // Get reliable duration from YTM's progress slider aria-valuemax.
    // CRITICAL: Do NOT use video.duration for clamping — after auto-advance
    // it is briefly NaN/0, which clamps every seek to 0 (song restarts).
    const slider = document.querySelector('ytmusic-player-bar #progress-bar')
    const sliderMax = slider ? parseFloat(slider.getAttribute('aria-valuemax') ?? '') : NaN
    const duration = isFinite(sliderMax) && sliderMax > 0
      ? sliderMax
      : (isFinite(v.duration) && v.duration > 0 ? v.duration : 0)

    // If we still have no valid duration, just set the raw value — don't clamp to 0
    const target = duration > 0
      ? Math.max(0, Math.min(seconds, duration))
      : Math.max(0, seconds)

    v.currentTime = target
    log(`seekTo(${target}) — duration=${duration}, readyState=${v.readyState}`)

    // Send an immediate snapshot after seeking so the renderer reflects the
    // new position right away — especially important when paused, because
    // the tick timer only sends while playing.
    setTimeout(() => {
      const np = snapshot()
      ipcRenderer.send('now-playing:changed', np)
    }, 50)
  },

  setVolume(level: number) {
    const clamped = Math.max(0, Math.min(level, 100))
    const v = getVideo()
    if (v) v.volume = clamped / 100

    // Also update YTM's own volume slider so it doesn't reset the value.
    // YTM uses a custom element (tp-yt-paper-slider#volume-slider) whose
    // .value property drives the internal volume state.
    const slider = document.querySelector<HTMLElement>('#volume-slider')
    if (slider && 'value' in slider) {
      (slider as unknown as { value: number }).value = clamped
      // Fire an immediate-value-change event that YTM's player listens to
      slider.dispatchEvent(new CustomEvent('immediate-value-change', { bubbles: true, detail: { value: clamped } }))
    }
  },

  getVolume(): number {
    const v = getVideo()
    return v ? Math.round(v.volume * 100) : 100
  },

  toggleLike()    { qs<HTMLElement>(SEL.likeButton)?.click() },
  toggleDislike() { qs<HTMLElement>(SEL.dislikeButton)?.click() },
  toggleShuffle() { qs<HTMLElement>(SEL.shuffleButton)?.click() },
  toggleRepeat()  { qs<HTMLElement>(SEL.repeatButton)?.click() },
}

// ─── IPC: Main → YTM (Komutlar) ──────────────────────────────────────────────

ipcRenderer.on('player:command', (_e, cmd: PlayerCommand) => {
  log(`player:command — action: ${cmd.action}${cmd.value !== undefined ? `, value: ${cmd.value}` : ''}`)
  switch (cmd.action) {
    case 'play':           player.play();           break
    case 'pause':          player.pause();          break
    case 'toggle-play':    player.togglePlay();     break
    case 'next':           player.next();           break
    case 'previous':       player.previous();       break
    case 'toggle-like':    player.toggleLike();     break
    case 'toggle-dislike': player.toggleDislike();  break
    case 'toggle-shuffle': player.toggleShuffle();  break
    case 'toggle-repeat':  player.toggleRepeat();   break
    case 'seek':
      // Seek is now handled by main process via executeJavaScript (page context).
      // This case is kept as fallback — main intercepts 'seek' before sending.
      if (typeof cmd.value === 'number') player.seekTo(cmd.value)
      break
    case 'seek-done' as any:
      // Main process performed seek via executeJavaScript — send snapshot update
      setTimeout(() => {
        ipcRenderer.send('now-playing:changed', snapshot())
      }, 50)
      break
    case 'set-volume':
      if (typeof cmd.value === 'number') player.setVolume(cmd.value)
      break
    default:
      log(`Bilinmeyen komut: ${(cmd as PlayerCommand).action}`)
  }
})

ipcRenderer.on('player:request-snapshot', () => {
  ipcRenderer.send('now-playing:changed', snapshot())
})

// ─── Queue Extraction ─────────────────────────────────────────────────────────

function getQueueDOMItems(): HTMLElement[] {
  // Collect queue items from all possible YTM queue containers,
  // deduplicating by element reference (a single item can match multiple selectors).
  const selectors = [
    'ytmusic-player-queue ytmusic-player-queue-item',
    '#queue-container ytmusic-player-queue-item',
    'ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_QUEUE"] ytmusic-responsive-list-item-renderer',
  ]
  const seen = new Set<Element>()
  const result: HTMLElement[] = []
  for (const sel of selectors) {
    document.querySelectorAll(sel).forEach((el) => {
      if (!seen.has(el)) {
        seen.add(el)
        result.push(el as HTMLElement)
      }
    })
  }
  return result
}

// Strip "(Official Audio)", "[Official Music Video]", etc. from a title string
function stripOfficialSuffix(s: string): string {
  return s
    .replace(/\s*[(\[][Oo]fficial\s*(Audio|Video|Music\s*Video|Lyric\s*Video|Visualizer|4K)[)\]]/g, '')
    .replace(/\s*[(\[](Resmi\s*(Müzik\s*Videosu|Video|Ses))[)\]]/gi, '') // Turkish
    .trim()
}

// Parse "ARTIST - TITLE" format that YTM sometimes uses in queue item titles
function splitArtistFromTitle(rawTitle: string, existingArtist: string): { title: string; artist: string } {
  // If we already have an artist from the DOM, just clean the title
  if (existingArtist) {
    return { title: stripOfficialSuffix(rawTitle), artist: existingArtist }
  }

  // Try "ARTIST - TITLE" or "ARTIST – TITLE" split
  const dashMatch = rawTitle.match(/^(.+?)\s*[-–—]\s*(.+)$/)
  if (dashMatch) {
    const possibleArtist = dashMatch[1].trim()
    const possibleTitle = stripOfficialSuffix(dashMatch[2].trim())
    // Only split if the "artist" part looks like a name (not too long, no weird chars)
    if (possibleArtist.length <= 60 && possibleTitle.length > 0) {
      return { title: possibleTitle, artist: possibleArtist }
    }
  }

  return { title: stripOfficialSuffix(rawTitle), artist: '' }
}

function getQueueItemArt(item: Element): string {
  // Try multiple image sources from the queue item
  const img = item.querySelector<HTMLImageElement>(
    'yt-img-shadow img, yt-image img, .thumbnail img, .song-image img, img.yt-core-image, img'
  )
  if (img) {
    // Prefer src, fallback to data-src for lazy-loaded images
    const src = img.src || img.getAttribute('data-src') || ''
    const url = toHiResUrl(src)
    if (url) return url
  }

  // Fallback: check background-image on thumbnail containers
  const thumbContainers = item.querySelectorAll('.thumbnail, yt-img-shadow, yt-image, .song-image')
  for (const el of thumbContainers) {
    const style = (el as HTMLElement).style?.backgroundImage
    if (style) {
      const match = style.match(/url\(["']?(.+?)["']?\)/)
      if (match?.[1]) {
        const url = toHiResUrl(match[1])
        if (url) return url
      }
    }
  }

  return ''
}

let _queueExtractCount = 0
// Rate-limit queue extraction logging: sadece her 5. çağrıda veya değişiklik olduğunda log
let _lastQueueLogCount = 0

function extractQueue(): QueueTrack[] {
  const callId = ++_queueExtractCount
  const shouldLog = callId <= 3 || callId % 5 === 0 // İlk 3 + her 5. çağrı
  const tracks: QueueTrack[] = []
  try {
    const queueItems = getQueueDOMItems()

    // Get currently playing track info from snapshot for reliable isPlaying detection
    const np = snapshot()
    const npTitle = stripOfficialSuffix(np.title).toLowerCase()
    const npArtist = np.artist.toLowerCase()

    if (shouldLog) {
      log(`[Q#${callId}] extractQueue START — DOM items=${queueItems.length}, snapshot="${np.title}" / "${np.artist}" (videoId=${np.videoId})`)
    }

    // Deduplicate: same normalized title+artist → keep first (or the playing one)
    const seen = new Map<string, number>() // dedupeKey → index in tracks[]
    let foundPlaying = false

    queueItems.forEach((item, rawIdx) => {
      const titleEl = item.querySelector('.song-title, .title, yt-formatted-string.title')
      // Artist selectors — prioritize confirmed YTM queue item structure:
      //   .byline-wrapper > yt-formatted-string.byline (textContent = artist name)
      const artistEl = item.querySelector(
        'yt-formatted-string.byline, ' +
        '.byline-wrapper yt-formatted-string, ' +
        '.byline a, ' +
        '.secondary-flex-columns yt-formatted-string a, ' +
        '.subtitle yt-formatted-string, ' +
        '.subtitle a, ' +
        'yt-formatted-string.subtitle, ' +
        '.secondary-flex-columns yt-formatted-string'
      )
      const durationEl = item.querySelector('.duration, .fixed-column yt-formatted-string, ytmusic-play-button-renderer + yt-formatted-string')

      const rawTitle = titleEl?.textContent?.trim() ?? ''
      if (!rawTitle) return
      const rawArtist = artistEl?.textContent?.trim() ?? ''

      // Parse artist from title if not found in DOM (handles "MOTIVE - ZIP (Official Audio)")
      const { title, artist } = splitArtistFromTitle(rawTitle, rawArtist)

      // Determine isPlaying: match ONLY against current snapshot title/artist
      // DOM "selected" attribute is unreliable (lags behind track changes)
      const normTitle = stripOfficialSuffix(title).toLowerCase()
      const normArtist = artist.toLowerCase()
      let isPlaying = false
      if (!foundPlaying && npTitle) {
        const titleMatch = normTitle === npTitle
        // Artist match: if either side is empty, consider it a match (queue often lacks artist)
        const artistMatch = !npArtist || !normArtist || normArtist.includes(npArtist) || npArtist.includes(normArtist)
        if (titleMatch && artistMatch) {
          isPlaying = true
          foundPlaying = true
        }
      }

      // Build dedup key from normalized data
      const dedupeKey = `${normTitle}|${normArtist}`

      const existingIdx = seen.get(dedupeKey)
      if (existingIdx !== undefined) {
        if (isPlaying) {
          tracks[existingIdx] = {
            title,
            artist,
            albumArt: getQueueItemArt(item),
            duration: durationEl?.textContent?.trim() ?? '',
            isPlaying: true,
          }
          log(`[Q#${callId}]   DEDUP raw[${rawIdx}] "${rawTitle}" → replaced existing, isPlaying=true`)
        }
        return // skip duplicate
      }

      seen.set(dedupeKey, tracks.length)
      tracks.push({
        title,
        artist,
        albumArt: getQueueItemArt(item),
        duration: durationEl?.textContent?.trim() ?? '',
        isPlaying,
      })
    })

    // Log result summary (rate-limited)
    if (shouldLog) {
      const playingTrack = tracks.find(t => t.isPlaying)
      log(`[Q#${callId}] extractQueue END — ${tracks.length} tracks (from ${queueItems.length} DOM), playing="${playingTrack?.title ?? 'NONE'}" / "${playingTrack?.artist ?? ''}", foundPlaying=${foundPlaying}`)
    }

  } catch (e) {
    logErr('Queue extraction hatası', e)
  }
  return tracks
}

// ─── Playlists Extraction ─────────────────────────────────────────────────────

function extractPlaylists(): PlaylistItem[] {
  const playlists: PlaylistItem[] = []
  try {
    // YTM sidebar: ytmusic-guide-section-renderer altındaki öğeler
    const guideItems = document.querySelectorAll(
      'ytmusic-guide-entry-renderer a, ' +
      'ytmusic-guide-section-renderer ytmusic-guide-entry-renderer a'
    )

    guideItems.forEach((a) => {
      const anchor = a as HTMLAnchorElement
      const title = anchor.textContent?.trim() ?? ''
      const href = anchor.href ?? ''
      if (!title || !href) return

      // Sistem navigasyonlarını atla (Home, Explore, Library zaten sidebar'da var)
      if (href.includes('/explore') || href === 'https://music.youtube.com/' || href.includes('/library')) return

      const img = anchor.querySelector<HTMLImageElement>('img')
      playlists.push({
        title,
        thumbnail: img ? toHiResUrl(img.src || '') : '',
        url: href,
      })
    })
  } catch (e) {
    logErr('Playlists extraction hatası', e)
  }
  return playlists
}

// ─── Home Feed Extraction ─────────────────────────────────────────────────────

/**
 * Resolves a thumbnail URL from a card element.
 * YTM uses lazy-loaded images with various patterns:
 *   - Standard <img src="...">
 *   - <img> inside yt-img-shadow with delayed src
 *   - data-src, data-thumb attributes for lazy loading
 *   - Placeholder data: URIs that should be skipped
 *
 * Tries multiple strategies to find a valid image URL.
 */
function resolveCardThumbnail(card: Element): string {
  // Strategy 1: Direct img src
  const imgs = card.querySelectorAll<HTMLImageElement>('img')
  for (const img of imgs) {
    const src = img.src || ''
    if (src && !src.startsWith('data:') && src.length > 10) {
      return toHiResUrl(src)
    }
    // Check lazy-load attributes
    const dataSrc = img.getAttribute('data-src') || img.getAttribute('data-thumb') || ''
    if (dataSrc && !dataSrc.startsWith('data:') && dataSrc.length > 10) {
      return toHiResUrl(dataSrc)
    }
  }

  // Strategy 2: yt-img-shadow component may store URL differently
  const ytImgShadow = card.querySelector('yt-img-shadow')
  if (ytImgShadow) {
    // Some versions of YTM put the image URL in a nested img that isn't
    // immediately visible, or in the component's own attributes
    const shadowImg = ytImgShadow.querySelector<HTMLImageElement>('img')
    if (shadowImg) {
      const src = shadowImg.src || shadowImg.getAttribute('data-src') || ''
      if (src && !src.startsWith('data:') && src.length > 10) {
        return toHiResUrl(src)
      }
    }
  }

  // Strategy 3: ytmusic-thumbnail-renderer stores thumbnail data
  const thumbRenderer = card.querySelector('ytmusic-thumbnail-renderer')
  if (thumbRenderer) {
    const thumbImg = thumbRenderer.querySelector<HTMLImageElement>('img')
    if (thumbImg) {
      const src = thumbImg.src || thumbImg.getAttribute('data-src') || ''
      if (src && !src.startsWith('data:') && src.length > 10) {
        return toHiResUrl(src)
      }
    }
  }

  // Strategy 4: Look for background-image on thumbnail containers
  const thumbContainers = card.querySelectorAll('[style*="background-image"]')
  for (const container of thumbContainers) {
    const style = container.getAttribute('style') || ''
    const match = style.match(/background-image:\s*url\(["']?([^"')]+)["']?\)/)
    if (match && match[1] && !match[1].startsWith('data:')) {
      return toHiResUrl(match[1])
    }
  }

  return ''
}

let homeFeedLogCount = 0

function extractHomeFeed(): HomeFeedSection[] {
  const sections: HomeFeedSection[] = []
  const shouldLogDetail = homeFeedLogCount < 3 // Log first 3 extractions in detail
  homeFeedLogCount++

  try {
    // YTM ana sayfa: carousel section'lar
    const sectionEls = document.querySelectorAll(
      'ytmusic-carousel-shelf-renderer, ' +
      'ytmusic-shelf-renderer, ' +
      'ytmusic-immersive-carousel-shelf-renderer'
    )

    let totalCards = 0
    let cardsWithThumb = 0
    let cardsWithUrl = 0

    sectionEls.forEach((section) => {
      const headerEl = section.querySelector(
        '#header .title, ' +
        'h2, ' +
        '.header yt-formatted-string, ' +
        'ytmusic-carousel-shelf-basic-header-renderer yt-formatted-string'
      )
      const sectionTitle = headerEl?.textContent?.trim() ?? ''
      if (!sectionTitle) return

      const items: HomeFeedCard[] = []
      const cardEls = section.querySelectorAll(
        'ytmusic-two-row-item-renderer, ' +
        'ytmusic-responsive-list-item-renderer, ' +
        'ytmusic-navigation-button-renderer'
      )

      cardEls.forEach((card) => {
        const titleEl = card.querySelector(
          '.title a, ' +
          '.title yt-formatted-string, ' +
          'yt-formatted-string.title'
        )
        const subtitleEl = card.querySelector(
          '.subtitle yt-formatted-string, ' +
          '.secondary-flex-columns yt-formatted-string, ' +
          '.subtitle a'
        )

        // URL extraction: try multiple strategies
        let url = ''

        // Strategy 1: anchor href on the card or inside it
        const linkEl = card.querySelector<HTMLAnchorElement>('a[href]')
        if (linkEl) {
          const href = linkEl.href || linkEl.getAttribute('href') || ''
          if (href && href !== '#' && !href.startsWith('javascript:')) {
            url = href
          }
        }

        // Strategy 2: data attributes on the card itself for videoId / playlistId / browseId
        if (!url) {
          // YTM two-row-item-renderer often has navigation endpoint data
          const navEndpoint = (card as HTMLElement).querySelector<HTMLElement>(
            '[data-navigation-endpoint], a[href*="watch"], a[href*="playlist"], a[href*="browse"]'
          )
          if (navEndpoint) {
            const navHref = navEndpoint.getAttribute('href') || ''
            if (navHref && navHref !== '#') {
              url = navHref.startsWith('http') ? navHref : `https://music.youtube.com${navHref}`
            }
          }
        }

        // Strategy 3: extract from all anchor tags, pick best match
        if (!url) {
          const allAnchors = card.querySelectorAll<HTMLAnchorElement>('a')
          for (const a of allAnchors) {
            const h = a.href || a.getAttribute('href') || ''
            if (h && h.includes('music.youtube.com') && h !== 'https://music.youtube.com/') {
              url = h
              break
            }
          }
        }

        const cardTitle = titleEl?.textContent?.trim() ?? ''
        if (!cardTitle) return

        const thumbnail = resolveCardThumbnail(card)
        totalCards++
        if (thumbnail) cardsWithThumb++
        if (url) cardsWithUrl++

        // Per-card diagnostic logging (first few extractions only)
        if (shouldLogDetail && items.length < 3) {
          const imgCount = card.querySelectorAll('img').length
          const allImgSrcs: string[] = []
          card.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
            allImgSrcs.push((img.src || img.getAttribute('data-src') || '(empty)').substring(0, 60))
          })
          log(`  Card "${cardTitle.substring(0, 30)}": thumb=${thumbnail ? 'YES' : 'NO'}, url=${url ? 'YES' : 'NO'}, imgs=${imgCount} [${allImgSrcs.join(', ')}]`)
        }

        items.push({
          title: cardTitle,
          subtitle: subtitleEl?.textContent?.trim() ?? '',
          thumbnail,
          url,
        })
      })

      if (items.length > 0) {
        sections.push({ title: sectionTitle, items })
      }
    })

    if (totalCards > 0) {
      log(`Home feed: ${sections.length} sections, ${totalCards} cards, ${cardsWithThumb} with thumb (${Math.round(cardsWithThumb / totalCards * 100)}%), ${cardsWithUrl} with URL (${Math.round(cardsWithUrl / totalCards * 100)}%)`)
    }
  } catch (e) {
    logErr('Home feed extraction hatası', e)
  }
  return sections
}

// ─── Lyrics Extraction ────────────────────────────────────────────────────────

function extractLyrics(): LyricsLine[] {
  const lines: LyricsLine[] = []
  try {
    // YTM lyrics panel
    const lyricsContainer = document.querySelector(
      'ytmusic-description-shelf-renderer, ' +
      '#tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"], ' +
      'ytmusic-section-list-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]'
    )

    if (!lyricsContainer) return lines

    const lineEls = lyricsContainer.querySelectorAll(
      '.description yt-formatted-string, ' +
      '.lyrics-content, ' +
      '.description'
    )

    if (lineEls.length === 0) {
      // Fallback: tüm text content'i satırlara böl
      const textContent = lyricsContainer.textContent?.trim() ?? ''
      if (textContent) {
        textContent.split('\n').forEach((line) => {
          const trimmed = line.trim()
          if (trimmed) {
            lines.push({ text: trimmed, isActive: false, isPast: false })
          }
        })
      }
    } else {
      lineEls.forEach((el) => {
        const text = el.textContent?.trim() ?? ''
        if (text) {
          text.split('\n').forEach((line) => {
            const trimmed = line.trim()
            if (trimmed) {
              lines.push({ text: trimmed, isActive: false, isPast: false })
            }
          })
        }
      })
    }
  } catch (e) {
    logErr('Lyrics extraction hatası', e)
  }
  return lines
}

// ─── User Info Extraction ─────────────────────────────────────────────────────

const USER_AVATAR_SELECTORS = [
  // Top-right account button avatar
  '#right-content ytmusic-pivot-bar-item-renderer img',
  '#right-content img',
  'ytmusic-pivot-bar-renderer img',
  // Account menu avatar
  '#avatar-btn img',
  '#avatar img',
  'tp-yt-paper-icon-button#avatar-btn img',
  // Sign-in button area
  'ytmusic-nav-bar img',
  'a[href*="accounts.google.com"] img',
  // Generic fallback
  'tp-yt-paper-icon-button img',
  'img.yt-img-shadow',
]

const USER_NAME_SELECTORS = [
  '#account-name',
  'yt-formatted-string.ytmusic-account-menu-item',
  '#account-name yt-formatted-string',
]

let lastUserInfoLogKey = ''

function extractUserInfo(): UserInfo {
  try {
    let avatar = ''
    let avatarSel = ''

    for (const sel of USER_AVATAR_SELECTORS) {
      try {
        const el = document.querySelector<HTMLImageElement>(sel)
        if (el) {
          const src = el.src || ''
          // Skip placeholder / empty / tiny / data URIs
          if (src && !src.startsWith('data:') && src.length > 20 && !src.includes('default_avatar')) {
            avatar = src
            avatarSel = sel
            break
          }
        }
      } catch { /* skip invalid selector */ }
    }

    let name = ''
    for (const sel of USER_NAME_SELECTORS) {
      try {
        const el = document.querySelector(sel)
        const text = el?.textContent?.trim() ?? ''
        if (text) {
          name = text
          break
        }
      } catch { /* skip */ }
    }

    // Fallback: detect sign-in by looking for sign-in button absence
    // If the sign-in button is NOT present, user is likely signed in
    const signInBtn = document.querySelector(
      'a[href*="accounts.google.com/ServiceLogin"], ' +
      'tp-yt-paper-button[aria-label*="Sign in"], ' +
      'a.sign-in-link'
    )
    const hasSignInBtn = !!signInBtn

    const isSignedIn = avatar !== '' || name !== '' || !hasSignInBtn

    const logKey = `${isSignedIn}|${name}|${avatar.substring(0, 30)}`
    if (logKey !== lastUserInfoLogKey) {
      lastUserInfoLogKey = logKey
      log(`UserInfo: signed=${isSignedIn}, name="${name}", avatar=${avatar ? 'YES (' + avatarSel + ')' : 'NO'}, signInBtn=${hasSignInBtn}`)
      if (!avatar && !name) {
        // Diagnostic: dump all images in nav area
        const navImgs = document.querySelectorAll('#right-content img, ytmusic-nav-bar img, ytmusic-pivot-bar-renderer img')
        log(`  Nav area images: ${navImgs.length}`)
        navImgs.forEach((img, i) => {
          const el = img as HTMLImageElement
          log(`    img[${i}]: src="${(el.src || '').substring(0, 80)}", parent=${el.parentElement?.tagName}`)
        })
      }
    }

    return { name, avatar, isSignedIn }
  } catch (e) {
    logErr('User info extraction hatası', e)
    return { name: '', avatar: '', isSignedIn: false }
  }
}

// ─── Queue Skip ───────────────────────────────────────────────────────────────

function skipToQueueIndex(index: number, title?: string, artist?: string): void {
  try {
    const allItems = getQueueDOMItems()
    let targetItem: HTMLElement | null = null

    // Strategy 1: Title+artist matching — reliable even after Luna UI reorder
    // Handles "ARTIST - TITLE (Official Audio)" format in YTM DOM
    if (title) {
      const normalTitle = stripOfficialSuffix(title).toLowerCase()
      const normalArtist = (artist ?? '').toLowerCase().trim()

      // Helper: extract & normalize title/artist from a DOM queue item
      const parseEl = (el: HTMLElement) => {
        const rawT = (el.querySelector('.song-title, .title, yt-formatted-string.title')?.textContent?.trim() ?? '')
        const rawA = (el.querySelector(
          'yt-formatted-string.byline, .byline-wrapper yt-formatted-string, .byline a, .secondary-flex-columns yt-formatted-string a, .subtitle yt-formatted-string, .subtitle a, yt-formatted-string.subtitle, .secondary-flex-columns yt-formatted-string'
        )?.textContent?.trim() ?? '')
        const parsed = splitArtistFromTitle(rawT, rawA)
        return { t: parsed.title.toLowerCase(), a: parsed.artist.toLowerCase() }
      }

      // Exact match
      for (const el of allItems) {
        const { t, a } = parseEl(el)
        if (t === normalTitle && (!normalArtist || a.includes(normalArtist) || normalArtist.includes(a))) {
          targetItem = el
          break
        }
      }

      // Partial/contains match fallback
      if (!targetItem) {
        for (const el of allItems) {
          const { t } = parseEl(el)
          if (t && normalTitle && (t.includes(normalTitle) || normalTitle.includes(t))) {
            targetItem = el
            break
          }
        }
      }
      log(`skipToQueue title-match: "${title}" / "${artist}" → ${targetItem ? 'FOUND' : 'NOT FOUND, falling back to index'}`)
    }

    // Strategy 2: Index-based fallback
    if (!targetItem) {
      targetItem = getQueueItemByIndex(index)
    }

    const clickedTitle = targetItem?.querySelector('.song-title, .title, yt-formatted-string.title')?.textContent?.trim() ?? '?'
    log(`skipToQueueIndex(${index}, "${title ?? ''}", "${artist ?? ''}") → clicking "${clickedTitle}"`)

    if (targetItem) {
      const playBtn = targetItem.querySelector<HTMLElement>('ytmusic-play-button-renderer, .play-button, tp-yt-paper-icon-button')
      if (playBtn) {
        playBtn.click()
      } else {
        targetItem.click()
      }
    } else {
      log(`  → ERROR: no item found at index ${index}`)
    }
  } catch (e) {
    logErr('Queue skip hatası', e)
  }
}

// ─── Queue Remove ─────────────────────────────────────────────────────────────

function getQueueItemByIndex(index: number): HTMLElement | null {
  // Uses the same DOM source and filtering as extractQueue() so indices match.
  const items = getQueueDOMItems()
  let filteredIdx = 0
  for (let i = 0; i < items.length; i++) {
    const el = items[i]
    const titleEl = el.querySelector('.song-title, .title, yt-formatted-string.title')
    const title = titleEl?.textContent?.trim() ?? ''
    if (!title) continue
    if (filteredIdx === index) return el
    filteredIdx++
  }
  return null
}

function removeFromQueue(index: number): void {
  try {
    const item = getQueueItemByIndex(index)
    if (!item) return

    // YTM queue items have a context menu with "Remove from queue".
    // Open the menu button → find the remove option → click it.
    const menuBtn = item.querySelector<HTMLElement>(
      'tp-yt-paper-icon-button.dropdown-trigger, ' +
      'yt-icon-button.dropdown-trigger, ' +
      'button[aria-label="Action menu"], ' +
      '#button.dropdown-trigger'
    )
    if (menuBtn) {
      menuBtn.click()
      // Wait for popup to render, then find "Remove" action
      setTimeout(() => {
        const menuItems = document.querySelectorAll(
          'tp-yt-paper-listbox ytmusic-menu-service-item-renderer, ' +
          'ytmusic-menu-popup-renderer ytmusic-menu-service-item-renderer'
        )
        for (const mi of menuItems) {
          const text = mi.textContent?.toLowerCase() ?? ''
          if (text.includes('remove') || text.includes('kaldır') || text.includes('sıradan çıkar')) {
            ;(mi as HTMLElement).click()
            // Re-extract and broadcast updated queue
            setTimeout(() => {
              ipcRenderer.send('queue:changed', extractQueue())
            }, 300)
            return
          }
        }
        // Close menu if remove option not found
        document.body.click()
      }, 150)
    }
  } catch (e) {
    logErr('Queue remove hatası', e)
  }
}

// ─── Queue Move (Reorder) ─────────────────────────────────────────────────────


function moveQueueItem(fromIndex: number, toIndex: number): void {
  try {
    if (fromIndex === toIndex) return
    log(`Queue move: ${fromIndex} → ${toIndex} (Luna-only UI reorder)`)
    // YTM exposes no queue reorder API (confirmed via deep probe: all custom keys = 0).
    // The renderer already applied an optimistic reorder to its React state.
    // skipToQueueIndex uses title+artist matching, so clicking a reordered item
    // still plays the correct song in YTM regardless of internal order.
  } catch (e) {
    logErr('Queue move hatası', e)
  }
}

// ─── Play Item (Direct Card Click) ───────────────────────────────────────────

function playItem(title: string, url: string): void {
  log(`playItem: title="${title}", url="${url}"`)

  // Strategy 1: If we have a valid URL, navigate to it
  if (url && url.includes('music.youtube.com')) {
    if (url.includes('watch?v=') || url.includes('watch?')) {
      // Direct watch URL — navigate and it auto-plays
      log(`playItem: navigating to watch URL`)
      window.location.href = url
      return
    }
    // Playlist/album/channel — navigate
    log(`playItem: navigating to non-watch URL`)
    window.location.href = url
    return
  }

  // Strategy 2: Find the card in DOM by title and click it
  log(`playItem: trying DOM click for "${title}"`)
  const cardEls = document.querySelectorAll(
    'ytmusic-two-row-item-renderer, ' +
    'ytmusic-responsive-list-item-renderer'
  )

  for (const card of cardEls) {
    const titleEl = card.querySelector(
      '.title a, .title yt-formatted-string, yt-formatted-string.title'
    )
    const cardTitle = titleEl?.textContent?.trim() ?? ''
    if (cardTitle === title) {
      log(`playItem: found matching card, clicking`)
      // Try to click the play overlay or the card itself
      const playBtn = card.querySelector<HTMLElement>(
        'ytmusic-play-button-renderer, .play-button, #play-button'
      )
      if (playBtn) {
        playBtn.click()
      } else {
        // Click the anchor or the card
        const anchor = card.querySelector<HTMLElement>('a')
        if (anchor) {
          anchor.click()
        } else {
          ;(card as HTMLElement).click()
        }
      }
      return
    }
  }

  log(`playItem: no matching card found for "${title}"`)
}

// ─── IPC: Queue/Playlists/HomeFeed/Lyrics/UserInfo istekleri ──────────────────

ipcRenderer.on('queue:request', () => {
  log('[QUEUE-BROADCAST] trigger=queue:request')
  const q = extractQueue()
  log(`[QUEUE-BROADCAST] sending ${q.length} tracks, playing="${q.find(t => t.isPlaying)?.title ?? 'NONE'}"`)
  ipcRenderer.send('queue:changed', q)
})

ipcRenderer.on('playlists:request', () => {
  ipcRenderer.send('playlists:changed', extractPlaylists())
})

ipcRenderer.on('home-feed:request', () => {
  ipcRenderer.send('home-feed:changed', extractHomeFeed())
})

ipcRenderer.on('lyrics:request', () => {
  ipcRenderer.send('lyrics:changed', extractLyrics())
})

ipcRenderer.on('user-info:request', () => {
  ipcRenderer.send('user-info:changed', extractUserInfo())
})

ipcRenderer.on('queue:skip-to', (_e, index: number, title?: string, artist?: string) => {
  skipToQueueIndex(index, title, artist)
})

ipcRenderer.on('queue:remove', (_e, index: number) => {
  removeFromQueue(index)
})

ipcRenderer.on('queue:move', (_e, fromIndex: number, toIndex: number) => {
  moveQueueItem(fromIndex, toIndex)
})

// navigation:navigate-to artık main process'te executeJavaScript ile
// SPA-uyumlu olarak çalıştırılıyor — preload handler'a gerek yok.

ipcRenderer.on('play-item', (_e, data: { title: string; url: string }) => {
  playItem(data.title, data.url)
})

// ─── Timer Cleanup ───────────────────────────────────────────────────────────

let videoPollTimer: ReturnType<typeof setInterval> | null = null

function cleanupTimers(): void {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null }
  if (dataUpdateTimer) { clearInterval(dataUpdateTimer); dataUpdateTimer = null }
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
  if (videoPollTimer) { clearInterval(videoPollTimer); videoPollTimer = null }
  // Video event listener'ları temizle (memory leak önleme)
  detachVideoListeners()
  attachedVideo = null
  // MutationObserver temizle
  if (_playerBarObserver) { _playerBarObserver.disconnect(); _playerBarObserver = null }
  // Selector cache'i temizle
  _selectorCache.clear()
}

window.addEventListener('beforeunload', cleanupTimers)

// ─── Gönderim Yolu 1: MutationObserver ───────────────────────────────────────

let debounceTimer: ReturnType<typeof setTimeout> | null = null

function debouncedTrackCheck(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    const np = snapshot()
    if (!np.title && !np.artist) return

    const key = makeChangeKey(np)
    if (key === lastChangeKey) return

    // Track changed — the DOM (title/artist) updated but the video element
    // may still hold the old source's currentTime/duration briefly.
    // Force-reset progress to 0 so the renderer doesn't show stale progress.
    if (np.videoId && np.videoId !== lastSnapshotVideoId) {
      log(`Track değişti: "${lastSnapshotVideoId}" → "${np.videoId}" — currentTime sıfırlanıyor`)
      lastSnapshotVideoId = np.videoId
      np.currentTime = 0

      // Re-broadcast queue so isPlaying marker updates for the new track
      setTimeout(() => {
        log('[QUEUE-BROADCAST] trigger=track-change')
        const q = extractQueue()
        log(`[QUEUE-BROADCAST] sending ${q.length} tracks, playing="${q.find(t => t.isPlaying)?.title ?? 'NONE'}"`)
        ipcRenderer.send('queue:changed', q)
      }, 500)
    }

    log(`MutationObserver değişim → "${np.title}" / artist="${np.artist}" / videoId="${np.videoId}" (isPlaying: ${np.isPlaying})`)
    lastChangeKey = key
    ipcRenderer.send('now-playing:changed', np)
  }, 200)
}

// ─── Gönderim Yolu 2: Video olayları ─────────────────────────────────────────

let lastIsPlaying: boolean | null = null
let lastVolume = -1

function onPlaybackChange(isPlaying: boolean): void {
  if (isPlaying === lastIsPlaying) return
  lastIsPlaying = isPlaying

  const np = snapshot()

  // Track changed during playback event — reset currentTime
  if (np.videoId && np.videoId !== lastSnapshotVideoId) {
    log(`Track değişti (playback event): "${lastSnapshotVideoId}" → "${np.videoId}"`)
    lastSnapshotVideoId = np.videoId
    np.currentTime = 0
  }

  const key = makeChangeKey(np)
  lastChangeKey = key

  log(`Video olayı — isPlaying: ${isPlaying}, "${np.title}" / "${np.artist}"`)
  ipcRenderer.send('playback:state-changed', isPlaying)
  ipcRenderer.send('now-playing:changed', np)
}

function onVolumeChange(vol: number): void {
  if (vol === lastVolume) return
  lastVolume = vol
  ipcRenderer.send('volume:changed', vol)
}

// ─── Gönderim Yolu 3: Tick timer ────────────────────────────────────────────

let tickTimer: ReturnType<typeof setInterval> | null = null

// ─── Periyodik veri güncellemeleri (queue, playlists, homefeed) ──────────────
let dataUpdateTimer: ReturnType<typeof setInterval> | null = null
let lastQueueKey = ''
let lastPlaylistsKey = ''

// ─── Video Event Listener'ları ────────────────────────────────────────────────

let attachedVideo: HTMLVideoElement | null = null

// Store listener references for proper cleanup (prevents memory leak)
let _playListener: (() => void) | null = null
let _pauseListener: (() => void) | null = null
let _endedListener: (() => void) | null = null
let _volumeListener: (() => void) | null = null

function detachVideoListeners(): void {
  if (attachedVideo) {
    if (_playListener) attachedVideo.removeEventListener('play', _playListener)
    if (_pauseListener) attachedVideo.removeEventListener('pause', _pauseListener)
    if (_endedListener) attachedVideo.removeEventListener('ended', _endedListener)
    if (_volumeListener) attachedVideo.removeEventListener('volumechange', _volumeListener)
  }
  _playListener = null
  _pauseListener = null
  _endedListener = null
  _volumeListener = null
}

function attachVideoListeners(video: HTMLVideoElement): void {
  // Already attached to this exact element — skip
  if (attachedVideo === video) return
  // If we had a different element before, clean up old listeners + timers
  if (attachedVideo) {
    detachVideoListeners()
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null }
  }
  attachedVideo = video
  log('Video element\'e listener\'lar eklendi')

  // Create named listeners so they can be removed later
  _playListener = () => onPlaybackChange(true)
  _pauseListener = () => onPlaybackChange(false)
  _endedListener = () => onPlaybackChange(false)
  _volumeListener = () => onVolumeChange(Math.round(video.volume * 100))

  video.addEventListener('play', _playListener)
  video.addEventListener('pause', _pauseListener)
  video.addEventListener('ended', _endedListener)
  video.addEventListener('volumechange', _volumeListener)

  if (!video.paused) {
    const np = snapshot()
    if (np.title || np.artist) {
      const key = makeChangeKey(np)
      log(`Video zaten çalıyor — ilk snapshot gönderiliyor: "${np.title}"`)
      lastChangeKey = key
      lastIsPlaying = true
      lastSnapshotVideoId = np.videoId
      ipcRenderer.send('now-playing:changed', np)
    }
  }

  // Tick timer: currentTime güncellemesi (1000ms — insan algısı için yeterli)
  // IMPORTANT: Use getVideo() instead of the captured 'video' variable.
  // If YTM replaces the <video> element (e.g. on track change), the captured
  // reference goes stale and video.paused returns true, freezing progress.
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = setInterval(() => {
    const v = getVideo()
    if (!v) return

    const np = snapshot()

    // Track changed mid-tick — reset progress to prevent stale carry-over
    if (np.videoId && np.videoId !== lastSnapshotVideoId) {
      log(`Track değişti (tick): "${lastSnapshotVideoId}" → "${np.videoId}"`)
      lastSnapshotVideoId = np.videoId
      np.currentTime = 0
    }

    // Always send when playing
    if (!v.paused) {
      ipcRenderer.send('now-playing:changed', np)
    }
  }, 1000)

  // Periyodik data güncellemeleri (10s interval — CPU yükünü yarıya indirmek için)
  if (dataUpdateTimer) clearInterval(dataUpdateTimer)
  dataUpdateTimer = setInterval(() => {
    // Check if video element was replaced (YTM can swap <video> elements)
    const currentVideo = getVideo()
    if (currentVideo && currentVideo !== attachedVideo) {
      log('Video element değişti — listener\'lar yeniden ekleniyor')
      attachVideoListeners(currentVideo)
    }

    // Queue güncelleme — key includes isPlaying so track changes trigger update
    const queue = extractQueue()
    const queueKey = queue.map(t => `${t.title}${t.isPlaying ? '▶' : ''}`).join('||')
    if (queueKey !== lastQueueKey) {
      log(`[QUEUE-BROADCAST] trigger=tick-timer, changed=${queueKey !== lastQueueKey}`)
      lastQueueKey = queueKey
      ipcRenderer.send('queue:changed', queue)
    }

    // Playlists güncelleme
    const playlists = extractPlaylists()
    const playlistsKey = playlists.map(p => p.title).join('||')
    if (playlistsKey !== lastPlaylistsKey) {
      lastPlaylistsKey = playlistsKey
      ipcRenderer.send('playlists:changed', playlists)
    }
  }, 10000)

  log('Tick timer ve data update timer başlatıldı')
}

// ─── MutationObserver Kurulumu ────────────────────────────────────────────────

let _playerBarObserver: MutationObserver | null = null

function setupObserver(): void {
  const playerBar = qs(SEL.playerBar)

  // Önceki observer'ı temizle (tekrar çağrılırsa leak olmaz)
  if (_playerBarObserver) {
    _playerBarObserver.disconnect()
    _playerBarObserver = null
  }

  if (playerBar) {
    log(`MutationObserver kuruluyor — playerBar: <${playerBar.tagName}>`)
    _playerBarObserver = new MutationObserver(() => debouncedTrackCheck())
    _playerBarObserver.observe(playerBar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['title', 'aria-label', 'src', 'href', 'class', 'aria-pressed', 'aria-checked'],
      characterData: true,
    })
    log('MutationObserver aktif')
  } else {
    log('UYARI: setupObserver çağrıldı ama playerBar bulunamadı')
  }

  const video = getVideo()
  if (video) {
    log('Video element bulundu')
    attachVideoListeners(video)
  } else {
    log('Video element henüz yok — 300ms poll başlatılıyor (max 30s)')
    if (videoPollTimer) clearInterval(videoPollTimer)
    videoPollTimer = setInterval(() => {
      const v = getVideo()
      if (v) {
        log('Video element poll ile bulundu')
        if (videoPollTimer) { clearInterval(videoPollTimer); videoPollTimer = null }
        attachVideoListeners(v)
      }
    }, 300)
    setTimeout(() => {
      if (videoPollTimer) { clearInterval(videoPollTimer); videoPollTimer = null }
      log('Video element 30s içinde bulunamadı — poll durduruldu')
    }, 30_000)
  }

  // İlk yükleme: home feed ve playlists'i gönder
  setTimeout(() => {
    const homeFeed = extractHomeFeed()
    if (homeFeed.length > 0) {
      ipcRenderer.send('home-feed:changed', homeFeed)
      log(`İlk home feed gönderildi: ${homeFeed.length} section`)
    }

    const playlists = extractPlaylists()
    if (playlists.length > 0) {
      lastPlaylistsKey = playlists.map(p => p.title).join('||')
      ipcRenderer.send('playlists:changed', playlists)
      log(`İlk playlists gönderildi: ${playlists.length} playlist`)
    }

    const userInfo = extractUserInfo()
    ipcRenderer.send('user-info:changed', userInfo)
    log(`User info gönderildi: ${userInfo.isSignedIn ? userInfo.name : 'giriş yapılmamış'}`)
  }, 3000)

  // Delayed re-extraction: YTM lazy-loads images, so re-parse after images
  // have had time to load. This catches thumbnails that were empty on first parse.
  setTimeout(() => {
    const homeFeed = extractHomeFeed()
    if (homeFeed.length > 0) {
      ipcRenderer.send('home-feed:changed', homeFeed)
      log(`Delayed home feed re-extraction: ${homeFeed.length} section`)
    }

    // Re-check user info after images load
    const userInfo2 = extractUserInfo()
    ipcRenderer.send('user-info:changed', userInfo2)
  }, 8000)

  // One more pass at 15s for very slow connections
  setTimeout(() => {
    const homeFeed = extractHomeFeed()
    if (homeFeed.length > 0) {
      ipcRenderer.send('home-feed:changed', homeFeed)
      log(`Late home feed re-extraction: ${homeFeed.length} section`)
    }

    // Final user info check
    const userInfo3 = extractUserInfo()
    ipcRenderer.send('user-info:changed', userInfo3)
    log(`Late user info: ${userInfo3.isSignedIn ? userInfo3.name : 'not signed in'}`)
  }, 15000)
}

// ─── DOM Tanısı ───────────────────────────────────────────────────────────────

function logDomDiagnostic(): void {
  const video = getVideo()
  const playerBar = qs(SEL.playerBar)
  log(
    `DOM tanısı — ` +
    `video: ${video ? 'VAR' : 'YOK'}, ` +
    `playerBar: ${playerBar ? 'VAR' : 'YOK'}, ` +
    `body çocukları: ${document.body?.childElementCount ?? 0}, ` +
    `readyState: ${document.readyState}`
  )
}

// ─── Retry Mekanizması ────────────────────────────────────────────────────────

function setupWithRetry(attempts = 0): void {
  if (qs(SEL.playerBar)) {
    log(`playerBar bulundu (${attempts}. denemede) — observer kuruluyor`)
    logDomDiagnostic()
    setupObserver()
    return
  }

  if (attempts === 0) {
    log('setupWithRetry başlatıldı — playerBar aranıyor...')
    logDomDiagnostic()
  }

  if (attempts >= 20) {
    log('HATA: playerBar 20 denemede (10s) bulunamadı')
    logDomDiagnostic()

    // playerBar olmasa bile home feed ve playlists'i dene
    setTimeout(() => {
      const homeFeed = extractHomeFeed()
      if (homeFeed.length > 0) {
        ipcRenderer.send('home-feed:changed', homeFeed)
      }
      const playlists = extractPlaylists()
      if (playlists.length > 0) {
        ipcRenderer.send('playlists:changed', playlists)
      }
      const userInfo = extractUserInfo()
      ipcRenderer.send('user-info:changed', userInfo)
    }, 2000)
    return
  }

  if (attempts % 5 === 4) {
    log(`setupWithRetry: deneme ${attempts + 1}/20 — playerBar henüz yok`)
    logDomDiagnostic()
  }

  setTimeout(() => setupWithRetry(attempts + 1), 500)
}

// ─── Başlatma ─────────────────────────────────────────────────────────────────

if (document.readyState === 'loading') {
  log('readyState "loading" — DOMContentLoaded bekleniyor')
  document.addEventListener('DOMContentLoaded', () => {
    log('DOMContentLoaded tetiklendi — 1500ms sonra setupWithRetry başlıyor')
    logDomDiagnostic()
    setTimeout(() => setupWithRetry(), 1500)
  })
} else {
  log(`readyState "${document.readyState}" — 1500ms sonra setupWithRetry başlıyor`)
  logDomDiagnostic()
  setTimeout(() => setupWithRetry(), 1500)
}
