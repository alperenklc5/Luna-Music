// ─── YouTubeMusicService ──────────────────────────────────────────────────────
// Primary data layer — Phase 5.3
//
// Uses youtubei.js (ESM-only, v17+) to query InnerTube directly using the
// user's cookies from ytmView's Electron session.  All methods are async and
// wrapped in try/catch so a single failure never brings down the app.
//
// IMPORTANT: youtubei.js is ESM-only.  The Electron main process is compiled
// as CJS by electron-vite.  We therefore import the library via dynamic
// `await import()` at runtime rather than a static top-level import.

import type { Innertube as InnertubeType } from 'youtubei.js'
import type { Session as ElectronSession } from 'electron'
import { join } from 'path'
import { app } from 'electron'
import type {
  HomeSection,
  HomeItem,
  PlaylistSummary,
  PlaylistDetail,
  BrowseDetail,
  Track,
  Lyrics,
  YTUserInfo,
  QueueItem,
  SearchResults,
  LyricsLine,
  ArtistDetail,
  ArtistSong,
} from '../../shared/types'

// ─── Logging helpers ──────────────────────────────────────────────────────────

function log(msg: string, ...args: unknown[]): void {
  console.log('[YTMService]', msg, ...args)
}

function warn(msg: string, ...args: unknown[]): void {
  console.warn('[YTMService] WARN', msg, ...args)
}

function err(msg: string, e: unknown): void {
  if (e instanceof Error) {
    console.error('[YTMService] ERROR', msg, e.message)
    if (e.stack) console.error(e.stack)
  } else {
    console.error('[YTMService] ERROR', msg, e)
  }
}

// ─── Thumbnail helpers ────────────────────────────────────────────────────────

/**
 * Pick the largest thumbnail from any node's thumbnail array.
 *
 * youtubei.js orders thumbnail arrays smallest → largest — so if the items
 * have no width/height we take the LAST element (highest resolution).
 * When size information IS present we sort descending by area instead.
 */
function bestThumb(thumbs: unknown, minSize = 400): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return ''
  const arr = thumbs as { url?: string; width?: number; height?: number }[]
  const hasSize = arr.some((t) => (t.width ?? 0) > 0)
  let best: { url?: string }
  if (hasSize) {
    best = [...arr].sort(
      (a, b) => ((b.width ?? 0) * (b.height ?? 0)) - ((a.width ?? 0) * (a.height ?? 0))
    )[0]
  } else {
    best = arr[arr.length - 1]
  }
  const url = best?.url ?? ''
  if (url.includes('lh3.googleusercontent.com') || url.includes('ggpht.com')) {
    return url.replace(/=w\d+-h\d+(-[a-z0-9]+)*/gi, `=w${minSize}-h${minSize}-l90-rj`)
  }
  return url
}

/**
 * Extract thumbnail URL from a youtubei.js node.
 *
 * Path 0 is the confirmed MusicTwoRowItem shape: item.thumbnail is a plain
 * JavaScript Array of Thumbnail objects (not a MusicThumbnail wrapper).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getThumb(item: any, minSize = 400): string {
  try {
    // Path 0: .thumbnail is a plain Thumbnail[] array — MusicTwoRowItem (confirmed)
    if (Array.isArray(item?.thumbnail) && item.thumbnail.length > 0) {
      const url = bestThumb(item.thumbnail, minSize)
      if (url) return url
    }

    // Path 1: .thumbnail.contents — MusicThumbnail ObservedArray (MusicResponsiveListItem)
    if (Array.isArray(item?.thumbnail?.contents) && item.thumbnail.contents.length > 0) {
      const url = bestThumb(item.thumbnail.contents, minSize)
      if (url) return url
    }

    // Path 2: .thumbnail.thumbnails
    if (Array.isArray(item?.thumbnail?.thumbnails) && item.thumbnail.thumbnails.length > 0) {
      const url = bestThumb(item.thumbnail.thumbnails, minSize)
      if (url) return url
    }

    // Path 3: flat .thumbnails array (some item types)
    if (Array.isArray(item?.thumbnails) && item.thumbnails.length > 0) {
      const url = bestThumb(item.thumbnails, minSize)
      if (url) return url
    }

    // Path 4: .thumbnail.thumbnail.contents (MusicThumbnailRenderer double-wrap)
    if (
      Array.isArray(item?.thumbnail?.thumbnail?.contents) &&
      item.thumbnail.thumbnail.contents.length > 0
    ) {
      const url = bestThumb(item.thumbnail.thumbnail.contents, minSize)
      if (url) return url
    }

    // Path 5: thumbnail_renderer chain
    const tr = item?.thumbnail_renderer?.music_thumbnail_renderer?.thumbnail?.thumbnails
    if (Array.isArray(tr) && tr.length > 0) {
      const url = bestThumb(tr, minSize)
      if (url) return url
    }

    // Path 6: MusicResponsiveListItem — MusicThumbnailRenderer inner .thumbnails array
    const mtr = item?.thumbnail?.music_thumbnail_renderer?.thumbnail?.thumbnails
    if (Array.isArray(mtr) && mtr.length > 0) {
      const url = bestThumb(mtr, minSize)
      if (url) return url
    }

    // Path 7: some nodes have .image as the thumbnail key
    if (Array.isArray(item?.image) && item.image.length > 0) {
      const url = bestThumb(item.image, minSize)
      if (url) return url
    }

    // Path 8: album art inside .album.music_thumbnail_renderer
    const albumThumb = item?.album?.music_thumbnail_renderer?.thumbnail?.thumbnails
    if (Array.isArray(albumThumb) && albumThumb.length > 0) {
      const url = bestThumb(albumThumb, minSize)
      if (url) return url
    }

    // Path 9: .author.thumbnails (artist avatar fallback)
    if (Array.isArray(item?.author?.thumbnails) && item.author.thumbnails.length > 0) {
      const url = bestThumb(item.author.thumbnails, minSize)
      if (url) return url
    }

    // Path 10: overlay.thumbnail
    if (Array.isArray(item?.overlay?.thumbnail?.contents) && item.overlay.thumbnail.contents.length > 0) {
      const url = bestThumb(item.overlay.thumbnail.contents, minSize)
      if (url) return url
    }
    if (Array.isArray(item?.overlay?.thumbnail?.thumbnails) && item.overlay.thumbnail.thumbnails.length > 0) {
      const url = bestThumb(item.overlay.thumbnail.thumbnails, minSize)
      if (url) return url
    }

    // Path 11: thumbnail_overlay
    if (Array.isArray(item?.thumbnail_overlay?.contents) && item.thumbnail_overlay.contents.length > 0) {
      const url = bestThumb(item.thumbnail_overlay.contents, minSize)
      if (url) return url
    }
    if (Array.isArray(item?.thumbnail_overlay?.thumbnails) && item.thumbnail_overlay.thumbnails.length > 0) {
      const url = bestThumb(item.thumbnail_overlay.thumbnails, minSize)
      if (url) return url
    }

    // Path 12: custom_thumbnail
    if (Array.isArray(item?.custom_thumbnail?.contents) && item.custom_thumbnail.contents.length > 0) {
      const url = bestThumb(item.custom_thumbnail.contents, minSize)
      if (url) return url
    }

  } catch { /* ignore */ }
  return ''
}

// ─── Text helper ──────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getText(node: any): string {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (typeof node.text === 'string') return node.text
  if (Array.isArray(node.runs)) {
    return (node.runs as { text: string }[]).map((r) => r.text).join('')
  }
  return ''
}

// ─── Duration text → seconds ──────────────────────────────────────────────────

/** Convert "3:42" or "1:03:22" strings to total seconds. Returns 0 on failure. */
function parseDurationText(text: string): number {
  if (!text) return 0
  const parts = text.trim().split(':').map(Number)
  if (parts.some(isNaN)) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

// ─── Thumbnail URL construction from video ID ─────────────────────────────────

function videoThumbUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
}

/**
 * Walk all known locations for a representative videoId that can back a
 * thumbnail URL when the item itself carries no image data.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractVideoIdForThumb(item: any, directVideoId?: string, browseId?: string): string {
  if (directVideoId) return directVideoId

  if (browseId?.startsWith('MPED') && browseId.length > 4) {
    return browseId.slice(4)
  }

  const runs = item?.title?.runs
  if (Array.isArray(runs)) {
    for (const run of runs as { endpoint?: { payload?: { videoId?: string }; watchEndpoint?: { videoId?: string } }; navigation_endpoint?: { watch_endpoint?: { video_id?: string } } }[]) {
      const vid =
        run?.endpoint?.payload?.videoId ??
        run?.endpoint?.watchEndpoint?.videoId ??
        run?.navigation_endpoint?.watch_endpoint?.video_id
      if (vid) return vid
    }
  }

  const overlayVid =
    item?.overlay?.content?.music_play_button_renderer?.play_navigation_endpoint
      ?.watch_endpoint?.video_id ??
    item?.overlay?.content?.music_play_button_renderer?.play_navigation_endpoint
      ?.watchEndpoint?.videoId
  if (overlayVid) return overlayVid

  return ''
}

// ─── parseHomeItem ────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseHomeItem(item: any): HomeItem | null {
  try {
    const title = getText(item?.title) || getText(item?.name)
    if (!title) return null

    const subtitle =
      getText(item?.subtitle) ||
      getText(item?.author) ||
      (Array.isArray(item?.artists)
        ? (item.artists as { name: string }[]).map((a) => a.name).join(', ')
        : '')

    // ── Navigation IDs — extracted BEFORE thumbnail so we can construct URLs ──

    const nav = item?.navigation_endpoint ?? item?.navigationEndpoint

    // item?.id is sometimes a browseId (e.g. 'MPREb_xxx', 'VLPLxxx') — we must NOT
    // use it as a videoId fallback or it will produce watch?v=MPREb_xxx URLs.
    // Instead, if it has a known browse prefix, treat it as a browseId fallback.
    const itemId: string | undefined = item?.id ? String(item.id) : undefined
    const itemIdIsBrowse = itemId
      ? /^(MPRE|OLAK|VL|PL|UC|FE|RD)/.test(itemId)
      : false

    const browseId: string | undefined =
      nav?.browse_endpoint?.browse_id ??
      nav?.browseEndpoint?.browseId ??
      // Only fall back to item.id when it looks like a real browseId prefix
      (itemIdIsBrowse ? itemId : undefined) ??
      undefined

    const videoId: string | undefined =
      nav?.watch_endpoint?.video_id ??
      nav?.watchEndpoint?.videoId ??
      // Only use item.id as videoId when it does NOT look like a browseId
      (!itemIdIsBrowse ? itemId : undefined) ??
      undefined

    const playlistId: string | undefined =
      nav?.watch_playlist_endpoint?.playlist_id ??
      nav?.watchPlaylistEndpoint?.playlistId ??
      item?.playlist_id ??
      item?.playlistId ??
      item?.overlay?.content?.music_play_button_renderer
        ?.play_navigation_endpoint?.watch_playlist_endpoint?.playlist_id ??
      undefined

    // ── Thumbnail: parsed fields → _raw → constructed URL ───────────────────

    let thumbnail = getThumb(item)

    if (!thumbnail) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = (item as any)?._raw
      if (raw) {
        const rawArr =
          raw?.thumbnail?.thumbnails ??
          raw?.thumbnail?.contents ??
          (Array.isArray(raw?.thumbnail) ? raw.thumbnail : null)
        if (rawArr) {
          const rawUrl = bestThumb(rawArr)
          if (rawUrl) thumbnail = rawUrl
        }
      }
    }

    if (!thumbnail) {
      const vidForThumb = extractVideoIdForThumb(item, videoId, browseId)
      if (vidForThumb) {
        thumbnail = videoThumbUrl(vidForThumb)
      }
    }

    // ── itemType ──────────────────────────────────────────────────────────────

    const itemType: HomeItem['itemType'] =
      playlistId ? 'playlist'
      : videoId ? 'video'
      : browseId ? 'album'
      : 'unknown'

    return { title, subtitle, thumbnail, videoId, playlistId, browseId, itemType }
  } catch (e) {
    err('parseHomeItem failed', e)
    return null
  }
}

// ─── Service class ────────────────────────────────────────────────────────────

export class YouTubeMusicService {
  private innertube: InnertubeType | null = null
  private readonly session: ElectronSession
  private initialized = false
  private initPromise: Promise<void> | null = null
  // Log the raw response once on first album/playlist fetch to verify youtubei.js shape
  private firstAlbumLog = true
  private firstPlaylistLog = true
  private cachedUserName: string | null = null

  // ── Shared: extract playlist author from header ────────────────────────────
  // Tries every known path in youtubei.js playlist headers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async extractPlaylistAuthor(header: any, playlistId?: string): Promise<string> {
    const NON_AUTHOR = /^(playlist|album|single|ep|public|private|unlisted|herkese açık|liste dışı|gizli|auto-generated|youtube music)$/i

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const findAuthorInRuns = (runs: any[]): string => {
      for (const r of runs) {
        const ep = r?.navigation_endpoint ?? r?.navigationEndpoint
        if (ep && r?.text?.trim()) {
          const t = r.text.trim()
          if (!NON_AUTHOR.test(t)) return t
        }
      }
      return ''
    }

    // 1. Structured author field (MusicDetailHeader)
    if (header?.author?.name) {
      return header.author.name
    }

    // 2. strapline_text_one (MusicResponsiveHeader)
    const straplineRuns = header?.strapline_text_one?.runs ?? []
    if (straplineRuns.length > 0) {
      const fromRuns = findAuthorInRuns(straplineRuns)
      if (fromRuns) return fromRuns
    }
    const straplinePlain = getText(header?.strapline_text_one) || ''
    if (straplinePlain && !NON_AUTHOR.test(straplinePlain.trim())) {
      return straplinePlain.trim()
    }

    // 3. subtitle runs — navigable runs (author links)
    if (header?.subtitle?.runs) {
      const found = findAuthorInRuns(header.subtitle.runs)
      if (found) return found
    }

    // 4. second_subtitle runs
    if (header?.second_subtitle?.runs) {
      const found = findAuthorInRuns(header.second_subtitle.runs)
      if (found) return found
    }

    // 5. Own playlists (subtitle contains visibility keywords)
    const subtitleText = getText(header?.subtitle) || ''
    const isOwnPlaylist = /\b(public|private|unlisted|herkese açık|liste dışı|gizli)\b/i.test(subtitleText)
    if (isOwnPlaylist) {
      if (!this.cachedUserName) {
        try {
          const user = await this.getCurrentUser()
          if (user?.name) this.cachedUserName = user.name
        } catch { /* ignore */ }
      }
      if (this.cachedUserName) return this.cachedUserName
    }

    // 6. YTM auto-generated playlists (RDCLAK/RDTMAK/RDEM prefix) → "YouTube Music"
    if (playlistId && /^(RDCLAK|RDTMAK|RDEM|RDAMVM)/i.test(playlistId)) {
      return 'YouTube Music'
    }

    // 7. Community playlists without explicit author: check if user owns it
    //    by comparing against the user's library playlists
    if (playlistId && !isOwnPlaylist) {
      try {
        if (!this.cachedUserName) {
          const user = await this.getCurrentUser()
          if (user?.name) this.cachedUserName = user.name
        }
        if (this.cachedUserName) {
          const libPlaylists = await this.getLibraryPlaylists()
          const isInLibrary = libPlaylists.some(
            (p) => p.id === playlistId || p.id === 'VL' + playlistId ||
                   p.id === playlistId.replace(/^VL/, '')
          )
          if (isInLibrary) return this.cachedUserName
        }
      } catch { /* ignore */ }
    }

    return ''
  }

  constructor(session: ElectronSession) {
    this.session = session
  }

  // ─── Initialize ────────────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    if (this.initPromise) return this.initPromise
    this.initPromise = this._doInit()
    try {
      await this.initPromise
    } finally {
      this.initPromise = null
    }
  }

  private async _doInit(): Promise<void> {
    if (this.initialized && this.innertube) {
      log('Already initialized — skipping')
      return
    }

    log('Initializing youtubei.js (dynamic ESM import)...')

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mod = await import('youtubei.js') as any
    const Innertube = mod.Innertube ?? mod.default?.Innertube
    const UniversalCache = mod.UniversalCache ?? mod.default?.UniversalCache

    if (!Innertube) {
      throw new Error('youtubei.js did not export Innertube — check package version')
    }

    const [domainCookies, urlCookies] = await Promise.all([
      this.session.cookies.get({ domain: '.youtube.com' }).catch(() => []),
      this.session.cookies.get({ url: 'https://music.youtube.com' }).catch(() => []),
    ])

    const seen = new Set<string>()
    const allCookies = [...domainCookies, ...urlCookies].filter((c) => {
      if (seen.has(c.name)) return false
      seen.add(c.name)
      return true
    })

    const cookieString = allCookies.map((c) => `${c.name}=${c.value}`).join('; ')
    const authCookies = allCookies.filter(
      (c) => c.name === 'SAPISID' || c.name.startsWith('__Secure')
    )
    log(
      `Cookies: ${allCookies.length} total (${authCookies.length} auth) — ` +
      `domain: ${domainCookies.length}, url: ${urlCookies.length}`
    )

    if (allCookies.length === 0) {
      warn('No .youtube.com cookies found — requests will be unauthenticated')
    }

    const cacheDir = join(app.getPath('userData'), 'youtubei-cache')
    const cacheInstance = UniversalCache ? new UniversalCache(true, cacheDir) : undefined

    this.innertube = await Innertube.create({
      cookie: cookieString || undefined,
      generate_session_locally: true,
      cache: cacheInstance,
    }) as InnertubeType

    this.initialized = true
    log('youtubei.js initialized successfully')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = (this.innertube as any)?.session?.context
      const userToken = ctx?.user?.onBehalfOfUser
      if (userToken) {
        log('Session authenticated (onBehalfOfUser token present)')
      } else {
        warn('onBehalfOfUser token missing — authenticated endpoints may fail')
      }
    } catch {
      warn('Could not inspect session context')
    }
  }

  async refreshCookies(): Promise<void> {
    log('refreshCookies — re-initializing with fresh cookies')
    this.initialized = false
    this.innertube = null
    await this.initialize()
  }

  private ensureReady(): InnertubeType {
    if (!this.innertube) {
      throw new Error('YouTubeMusicService not initialized. Call initialize() first.')
    }
    return this.innertube
  }

  get isReady(): boolean {
    return this.initialized && this.innertube !== null
  }

  // ─── getHomeFeed ────────────────────────────────────────────────────────────

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private parseSections(rawSections: any[]): HomeSection[] {
    const sections: HomeSection[] = []

    for (const section of rawSections) {
      try {
        const header = section?.header ?? section?.basic_header
        const titleText =
          getText(header?.title) ||
          getText(section?.title)

        if (!titleText) continue

        const rawItems: unknown[] = section?.contents ?? section?.items ?? []

        const items: HomeItem[] = []
        for (const rawItem of rawItems) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const unwrapped: any =
            (rawItem as { music_two_row_item_renderer?: unknown })?.music_two_row_item_renderer ??
            (rawItem as { music_responsive_list_item_renderer?: unknown })?.music_responsive_list_item_renderer ??
            rawItem

          const parsed = parseHomeItem(unwrapped)
          if (parsed) items.push(parsed)
        }

        if (items.length > 0) {
          const withThumb = items.filter((i) => i.thumbnail).length
          log(`  "${titleText}": ${items.length} items (${withThumb} with thumbnail)`)
          sections.push({ title: titleText, items })
        }
      } catch (e) {
        err('Error parsing section', e)
      }
    }

    return sections
  }

  async getHomeFeed(): Promise<HomeSection[]> {
    const yt = this.ensureReady()
    log('getHomeFeed() — fetching...')

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let home = await (yt as any).music.getHomeFeed()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rawSections: any[] = home?.sections ?? []
    log(`getHomeFeed() — initial sections: ${rawSections.length}`)

    // Fetch continuation pages to get more sections (max 3 pages total)
    let page = 1
    while (home?.has_continuation && page < 3) {
      try {
        log(`getHomeFeed() — fetching continuation page ${page + 1}...`)
        home = await home.getContinuation()
        const moreSections = home?.sections ?? []
        log(`getHomeFeed() — continuation page ${page + 1}: ${moreSections.length} sections`)
        rawSections = rawSections.concat(moreSections)
        page++
      } catch (e) {
        warn('getHomeFeed() continuation failed:', e)
        break
      }
    }

    log(`getHomeFeed() — total raw sections after continuations: ${rawSections.length}`)

    const sections = this.parseSections(rawSections)

    log(
      `getHomeFeed() — parsed ${sections.length} sections, ` +
      `${sections.reduce((n, s) => n + s.items.length, 0)} total items`
    )

    if (sections.length === 0 && rawSections.length > 0) {
      warn('getHomeFeed() returned 0 parsed sections — logging raw structure')
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sample = rawSections[0] as any
        warn('rawSections[0] keys:', Object.keys(sample ?? {}).join(', '))
        warn('rawSections[0].type:', sample?.type)
        warn('rawSections[0].header:', JSON.stringify(sample?.header)?.substring(0, 200))
        warn('rawSections[0].contents?.length:', sample?.contents?.length)
      } catch { /* ignore */ }
    }

    return sections
  }

  // ─── getExploreFeed ─────────────────────────────────────────────────────────
  // Fetches YouTube Music's Explore page — new releases, trending, charts, moods.

  async getExploreFeed(): Promise<HomeSection[]> {
    const yt = this.ensureReady()
    log('getExploreFeed() — fetching...')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const explore = await (yt as any).music.getExplore()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawSections: any[] = explore?.sections ?? []
      log(`getExploreFeed() — raw sections: ${rawSections.length}`)

      const sections = this.parseSections(rawSections)

      log(
        `getExploreFeed() — parsed ${sections.length} sections, ` +
        `${sections.reduce((n, s) => n + s.items.length, 0)} total items`
      )
      return sections
    } catch (e) {
      err('getExploreFeed() failed', e)
      return []
    }
  }

  // ─── getLibraryPlaylists ───────────────────────────────────────────────────

  async getLibraryPlaylists(): Promise<PlaylistSummary[]> {
    const yt = this.ensureReady()
    log('getLibraryPlaylists() — calling yt.music.getLibrary()...')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const library = await (yt as any).music.getLibrary()

      const rawSections: unknown[] = library?.sections ?? library?.contents ?? []
      log(`getLibrary() — ${rawSections.length} sections`)

      const playlists: PlaylistSummary[] = []

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const rawSection of rawSections as any[]) {
        const sectionItems: unknown[] = rawSection?.contents ?? rawSection?.items ?? []

        for (const rawItem of sectionItems) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const item: any =
            (rawItem as { music_two_row_item_renderer?: unknown })?.music_two_row_item_renderer ??
            (rawItem as { music_responsive_list_item_renderer?: unknown })?.music_responsive_list_item_renderer ??
            rawItem

          try {
            const name = getText(item?.title) || getText(item?.name)
            if (!name) continue

            const nav = item?.navigation_endpoint ?? item?.navigationEndpoint
            const id: string =
              item?.id ??
              item?.playlist_id ??
              nav?.browse_endpoint?.browse_id ??
              nav?.browseEndpoint?.browseId ??
              ''

            if (!id) continue

            const thumbnail = getThumb(item)
            const trackCount: number | undefined =
              typeof item?.item_count === 'number' ? item.item_count : undefined

            // For library items: look for runs with channel navigation (UC prefix)
            let author: string | undefined = item?.author?.name || undefined

            if (!author && item?.subtitle?.runs) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const runs: any[] = item.subtitle.runs
              const authorRun = runs.find(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (r: any) => {
                  const ep = r?.navigation_endpoint ?? r?.navigationEndpoint
                  const browseId = ep?.browse_endpoint?.browse_id ?? ep?.browseEndpoint?.browseId ?? ''
                  return browseId.startsWith('UC')
                }
              )
              if (authorRun?.text) author = authorRun.text.trim()
            }

            playlists.push({ id, name, thumbnail: thumbnail || null, trackCount, author })
          } catch (e) {
            err('Error parsing library item', e)
          }
        }
      }

      log(`getLibraryPlaylists() — ${playlists.length} playlists`)
      return playlists
    } catch (e) {
      err('getLibraryPlaylists() / getLibrary() failed', e)
      return []
    }
  }

  // ─── getLibrary ────────────────────────────────────────────────────────────
  // Fetches ALL library sections (playlists, artists, albums, subscriptions).
  // Logs the raw youtubei.js response extensively so we can discover its shape.
  // Returns parsed HomeSection[] — best-effort; some sections may be empty.

  async getLibrary(): Promise<HomeSection[]> {
    const yt = this.ensureReady()
    log('getLibrary() — fetching full library structure...')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const library = await (yt as any).music.getLibrary()

      // ── Log raw structure for discovery ─────────────────────────────────────
      log(`getLibrary() raw top-level keys: ${Object.keys(library ?? {}).join(', ')}`)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawSections: any[] = library?.sections ?? library?.contents ?? []
      log(`getLibrary() raw section count: ${rawSections.length}`)

      for (let i = 0; i < rawSections.length; i++) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const s = rawSections[i] as any
        const sTitle =
          getText(s?.header?.title) ||
          getText(s?.basic_header?.title) ||
          getText(s?.title) ||
          `[Section ${i}]`
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sItems: any[] = s?.contents ?? s?.items ?? []
        log(`  [${i}] "${sTitle}": ${sItems.length} items, keys: ${Object.keys(s ?? {}).join(', ')}`)
        if (sItems.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const first = sItems[0] as any
          const unwrapped = first?.music_two_row_item_renderer ?? first?.music_responsive_list_item_renderer ?? first
          log(`    first-item keys: ${Object.keys(unwrapped ?? {}).join(', ')}`)
          try {
            const parsed = parseHomeItem(unwrapped)
            if (parsed) log(`    first-item parsed: ${JSON.stringify({ title: parsed.title, browseId: parsed.browseId, videoId: parsed.videoId, itemType: parsed.itemType })}`)
          } catch { /* skip */ }
        }
      }

      // ── Parse all sections → HomeSection[] ──────────────────────────────────
      const sections: HomeSection[] = []

      for (const section of rawSections) {
        try {
          const header = section?.header ?? section?.basic_header
          const titleText =
            getText(header?.title) ||
            getText(section?.title) ||
            ''
          if (!titleText) continue

          const rawItems: unknown[] = section?.contents ?? section?.items ?? []
          const items: HomeItem[] = []

          for (const rawItem of rawItems) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const unwrapped: any =
              (rawItem as { music_two_row_item_renderer?: unknown })?.music_two_row_item_renderer ??
              (rawItem as { music_responsive_list_item_renderer?: unknown })?.music_responsive_list_item_renderer ??
              rawItem

            const parsed = parseHomeItem(unwrapped)
            if (parsed) items.push(parsed)
          }

          if (items.length > 0) {
            sections.push({ title: titleText, items })
            log(`  Parsed section "${titleText}": ${items.length} items`)
          }
        } catch (e) {
          err('Error parsing library section', e)
        }
      }

      log(`getLibrary() — total parsed sections: ${sections.length}`)
      return sections
    } catch (e) {
      err('getLibrary() failed', e)
      return []
    }
  }

  // ─── getSubscribedArtists ─────────────────────────────────────────────────
  // Fetches the user's subscribed artists/channels from YouTube Music.
  // Uses the InnerTube browse endpoint with browseId "FEmusic_library_corpus_artists".

  async getSubscribedArtists(): Promise<HomeItem[]> {
    const yt = this.ensureReady()
    log('getSubscribedArtists() — fetching...')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const innerTube = yt as any

      // Try multiple approaches to get subscribed artists

      // Approach 1: Direct InnerTube browse request
      log('getSubscribedArtists() — trying actions.execute /browse ...')
      const response = await innerTube.actions.execute('/browse', {
        browseId: 'FEmusic_library_corpus_artists',
        client: 'YTMUSIC',
      })

      // Log the raw response structure for debugging
      const data = response?.data ?? response
      log(`getSubscribedArtists() — response type: ${typeof data}, keys: ${Object.keys(data ?? {}).join(', ')}`)

      // The response from actions.execute is raw — we need to navigate it manually
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tabContents: any =
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ??
        data?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ??
        []

      log(`getSubscribedArtists() — tabContents: ${Array.isArray(tabContents) ? tabContents.length : 'not array'}`)

      const artists: HomeItem[] = []

      if (Array.isArray(tabContents)) {
        for (const section of tabContents) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const items: any[] =
            section?.musicShelfRenderer?.contents ??
            section?.gridRenderer?.items ??
            section?.itemSectionRenderer?.contents ??
            []

          log(`getSubscribedArtists() — section items: ${items.length}, sectionType: ${Object.keys(section ?? {}).join(',')}`)

          for (const rawItem of items) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const renderer: any =
              rawItem?.musicResponsiveListItemRenderer ??
              rawItem?.musicTwoRowItemRenderer ??
              rawItem

            // Extract title from flexColumns or title field
            let title = ''
            const flexCols = renderer?.flexColumns
            if (Array.isArray(flexCols) && flexCols.length > 0) {
              const runs = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
              if (Array.isArray(runs)) title = runs.map((r: { text: string }) => r.text).join('')
            }
            if (!title) {
              const titleRuns = renderer?.title?.runs
              if (Array.isArray(titleRuns)) title = titleRuns.map((r: { text: string }) => r.text).join('')
            }
            if (!title) continue

            // Extract browseId
            let browseId = ''
            const navEndpoint =
              renderer?.navigationEndpoint ??
              renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
            if (navEndpoint?.browseEndpoint?.browseId) {
              browseId = navEndpoint.browseEndpoint.browseId
            }
            // Also check flexColumns for navigation
            if (!browseId && Array.isArray(flexCols)) {
              const runs = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
              if (Array.isArray(runs)) {
                for (const run of runs) {
                  if (run?.navigationEndpoint?.browseEndpoint?.browseId) {
                    browseId = run.navigationEndpoint.browseEndpoint.browseId
                    break
                  }
                }
              }
            }

            // Extract subtitle (subscriber count etc.)
            let subtitle = ''
            if (Array.isArray(flexCols) && flexCols.length > 1) {
              const subRuns = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
              if (Array.isArray(subRuns)) subtitle = subRuns.map((r: { text: string }) => r.text).join('')
            }

            // Extract thumbnail
            let thumbnail = ''
            const thumbs = renderer?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
                           renderer?.thumbnail?.thumbnails ?? []
            if (Array.isArray(thumbs) && thumbs.length > 0) {
              // Pick the largest thumbnail
              const sorted = [...thumbs].sort((a: { width?: number }, b: { width?: number }) =>
                (b.width ?? 0) - (a.width ?? 0))
              thumbnail = sorted[0]?.url ?? ''
            }

            artists.push({
              title,
              subtitle: subtitle || 'Artist',
              thumbnail,
              browseId,
              itemType: 'unknown',
            })
          }
        }
      }

      log(`getSubscribedArtists() — ${artists.length} artists found`)
      return artists
    } catch (e) {
      err('getSubscribedArtists() failed', e)
      return []
    }
  }

  // ─── getPlaylist ───────────────────────────────────────────────────────────

  async getPlaylist(id: string): Promise<PlaylistDetail | null> {
    const yt = this.ensureReady()
    log(`getPlaylist("${id}") — fetching...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let playlist = await (yt as any).music.getPlaylist(id)

      const title =
        getText(playlist?.header?.title) ||
        getText(playlist?.title) ||
        'Playlist'

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const header: any = playlist?.header
      const author = await this.extractPlaylistAuthor(header, id)

      // Request high-res thumbnail for the playlist hero (full-width on desktop)
      const thumbnail = getThumb(playlist?.header, 1200) || getThumb(playlist, 1200)

      const tracks: Track[] = []

      // Collect items from the initial page + all continuation pages
      let page = 0
      while (playlist) {
        const rawItems: unknown[] = playlist?.contents ?? playlist?.items ?? []
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const raw of rawItems as any[]) {
          try {
            // Skip ContinuationItem nodes (they are pagination markers, not real tracks)
            if (raw?.type === 'ContinuationItem') continue

            const item =
              raw?.music_responsive_list_item_renderer ??
              raw?.music_two_row_item_renderer ??
              raw

            const itemTitle =
              getText(item?.title) ||
              getText(item?.flex_columns?.[0]?.music_responsive_list_item_flex_column_renderer?.text)
            if (!itemTitle) continue

            const videoId: string =
              item?.navigation_endpoint?.watch_endpoint?.video_id ??
              item?.navigationEndpoint?.watchEndpoint?.videoId ??
              item?.id ??
              ''
            if (!videoId) continue

            const artistText =
              getText(item?.subtitle) ||
              (Array.isArray(item?.artists)
                ? item.artists.map((a: { name: string }) => a.name).join(', ')
                : '') ||
              getText(item?.flex_columns?.[1]?.music_responsive_list_item_flex_column_renderer?.text) ||
              ''

            const durationSecs: number = item?.duration?.seconds ?? item?.length_seconds ?? 0

            // Extract setVideoId (needed for playlist removal)
            const setVideoId: string =
              item?.endpoint?.payload?.playlistSetVideoId ??
              item?.playlistSetVideoId ??
              item?.set_video_id ??
              item?.playlist_set_video_id ??
              raw?.playlistSetVideoId ??
              raw?.set_video_id ??
              ''

            tracks.push({
              videoId,
              title: itemTitle,
              artist: artistText,
              thumbnail: getThumb(item),
              duration: durationSecs,
              ...(setVideoId ? { setVideoId } : {}),
            })
          } catch (e) {
            err('Error parsing playlist track', e)
          }
        }

        // Fetch next page if continuation exists (safety limit: 20 pages ≈ 2000 tracks)
        if (playlist.has_continuation && page < 20) {
          page++
          log(`getPlaylist("${id}") — fetching continuation page ${page}...`)
          playlist = await playlist.getContinuation()
        } else {
          break
        }
      }

      log(`getPlaylist() — "${title}" by "${author ?? '?'}" with ${tracks.length} tracks (${page + 1} page(s))`)
      return { id, title, thumbnail, trackCount: tracks.length, tracks, author }
    } catch (e) {
      err(`getPlaylist("${id}") failed`, e)
      return null
    }
  }

  // ─── getAlbum ──────────────────────────────────────────────────────────────
  // Dedicated public method for album browseIds (MPRE / MPREb_ / OLAK).
  // Exposed as yt-data:album IPC + window.lunaAPI.data.getAlbum().

  async getAlbum(browseId: string): Promise<BrowseDetail | null> {
    log(`getAlbum("${browseId}")`)
    return this._getAlbumAsBrowse(browseId)
  }

  // ─── getBrowseDetail ───────────────────────────────────────────────────────
  // Unified entry point for home-feed card detail views.
  // Routes to album or playlist based on browseId prefix.
  //
  //   MPRE / MPREb_ / OLAK → yt.music.getAlbum()
  //   VL / PL → yt.music.getPlaylist()
  //   anything else → attempt playlist

  async getBrowseDetail(browseId: string): Promise<BrowseDetail | null> {
    log(`getBrowseDetail("${browseId}")`)

    const isAlbum =
      browseId.startsWith('MPRE') ||
      browseId.startsWith('MPREb_') ||
      browseId.startsWith('OLAK')

    if (isAlbum) {
      return this._getAlbumAsBrowse(browseId)
    }

    const playlistId = browseId.startsWith('VL') ? browseId.slice(2) : browseId
    return this._getPlaylistAsBrowse(browseId, playlistId)
  }

  private async _getAlbumAsBrowse(browseId: string): Promise<BrowseDetail | null> {
    const yt = this.ensureReady()
    log(`_getAlbumAsBrowse("${browseId}") — calling yt.music.getAlbum()...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const album = await (yt as any).music.getAlbum(browseId)

      if (this.firstAlbumLog) {
        this.firstAlbumLog = false
        log(`getAlbum() first response — top-level keys: ${Object.keys(album ?? {}).join(', ')}`)
        log(`getAlbum() header keys: ${Object.keys(album?.header ?? {}).join(', ')}`)
        log(`getAlbum() header.subtitle: ${JSON.stringify(album?.header?.subtitle)?.substring(0, 300) ?? '(none)'}`)
        log(`getAlbum() contents length: ${(album?.contents?.contents ?? album?.contents ?? []).length}`)
        // Log playlist_id locations for debugging queue context
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const a = album as any
        log(`getAlbum() playlist_id hunt: album.playlist_id=${a?.playlist_id}, header.playlist_id=${a?.header?.playlist_id}, header.menu.playlist_id=${a?.header?.menu?.playlist_id}`)
        log(`getAlbum() url fields: album.url=${a?.url}, microformat.url_canonical=${a?.microformat?.microformat_data_renderer?.url_canonical}`)
        try {
          const firstTrack = (album?.contents?.contents ?? album?.contents ?? [])[0]
          log(`getAlbum() first track keys: ${Object.keys(firstTrack ?? {}).join(', ')}`)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ft = firstTrack as any
          const item = ft?.music_responsive_list_item_renderer ?? ft
          const we = item?.navigation_endpoint?.watch_endpoint ?? item?.navigationEndpoint?.watchEndpoint ?? {}
          log(`getAlbum() first track watch_endpoint: ${JSON.stringify(we).substring(0, 500)}`)
          const ov = item?.overlay?.content?.music_play_button_renderer?.play_navigation_endpoint?.watch_endpoint ?? {}
          log(`getAlbum() first track overlay watch_endpoint: ${JSON.stringify(ov).substring(0, 500)}`)
        } catch { /* noop */ }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const header: any = album?.header

      const title = getText(header?.title) || getText(album?.title) || 'Album'

      // Artist: try multiple fields (youtubei.js can structure this differently)
      let artist =
        getText(header?.artist) ||
        getText(header?.author) ||
        getText(header?.strapline_text_one) ||
        ''

      if (!artist) {
        // subtitle.runs in album headers typically contain: "Artist • Year • N songs"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const runs: any[] = header?.subtitle?.runs ?? []

        // Prefer runs with artist channel endpoints (UC prefix)
        const artistRuns = runs.filter(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (r: any) => {
            const bid =
              r?.endpoint?.browseEndpoint?.browseId ??
              r?.navigation_endpoint?.browse_endpoint?.browse_id ??
              ''
            return typeof bid === 'string' && bid.startsWith('UC')
          }
        )

        if (artistRuns.length > 0) {
          // Collect artist names with their separators
          const parts: string[] = []
          for (let ri = 0; ri < runs.length; ri++) {
            const r = runs[ri]
            const bid =
              r?.endpoint?.browseEndpoint?.browseId ??
              r?.navigation_endpoint?.browse_endpoint?.browse_id ??
              ''
            const isArtist = typeof bid === 'string' && bid.startsWith('UC')
            const isSep = /^[\s,&·•]+$/.test(r?.text ?? '')
            if (isArtist) {
              parts.push(r.text)
            } else if (isSep && parts.length > 0 && ri < runs.length - 1) {
              parts.push(r.text)
            }
          }
          while (parts.length > 0 && /^[\s,&·•]+$/.test(parts[parts.length - 1])) {
            parts.pop()
          }
          artist = parts.join('').trim()
        }

        if (!artist) {
          // Fallback: filter out separators, years, type labels
          artist = runs
            .filter(
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (r: any) => r?.text && !/^[\s·•]+$/.test(r.text) && !/^\d{4}$/.test(r.text)
                && !['songs', 'song'].includes(r.text.toLowerCase())
                && !/^\d+\s+(songs?|tracks?)$/i.test(r.text)
            )
            .map((r: { text: string }) => r.text)
            .join('')
            .trim()
        }
      }

      // Year: look for a 4-digit year in subtitle runs
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const subRuns: any[] = header?.subtitle?.runs ?? []
      const yearRun = subRuns.find((r: { text?: string }) => /^\d{4}$/.test(r?.text ?? ''))
      const year = yearRun?.text as string | undefined

      // Request high-res thumbnail for the album hero (full-width on desktop)
      const HI_RES = 1200
      const thumbnail =
        getThumb(header, HI_RES) ||
        getThumb(album?.header, HI_RES) ||
        getThumb(album, HI_RES) ||
        ''

      // Tracks from contents
      const rawContents: unknown[] =
        album?.contents?.contents ??
        album?.contents ??
        []

      // Extract the album's playlist ID (OLAK...) for queue context when playing tracks.
      // Without this, YTM loads the track standalone and skip/prev uses autoplay instead
      // of the album's track list.
      let albumPlaylistId: string | undefined
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const albumAny = album as any

      // 1. album.url = "https://music.youtube.com/playlist?list=OLAK5uy_xxx"
      //    (from youtubei.js MicroformatData.url_canonical)
      const urlMatch = albumAny?.url?.match?.(/[?&]list=([^&]+)/)
      if (urlMatch) albumPlaylistId = urlMatch[1]

      // 2. Direct fields on album object
      if (!albumPlaylistId) {
        albumPlaylistId =
          albumAny?.playlist_id ??
          albumAny?.playlistId ??
          albumAny?.header?.playlist_id ??
          undefined
      }

      // 3. Try page-level microformat
      if (!albumPlaylistId) {
        const pageUrl = albumAny?.page?.microformat?.url_canonical ?? albumAny?.page?.microformat?.url ?? ''
        const pageMatch = pageUrl.match?.(/[?&]list=([^&]+)/)
        if (pageMatch) albumPlaylistId = pageMatch[1]
      }

      log(`Album playlistId extraction: url="${albumAny?.url ?? ''}", result="${albumPlaylistId ?? '(none)'}"`)


      const tracks: Track[] = []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const raw of rawContents as any[]) {
        try {
          const item = raw?.music_responsive_list_item_renderer ?? raw

          const itemTitle =
            getText(item?.title) ||
            getText(item?.flex_columns?.[0]?.music_responsive_list_item_flex_column_renderer?.text)
          if (!itemTitle) continue

          const videoId: string =
            item?.navigation_endpoint?.watch_endpoint?.video_id ??
            item?.navigationEndpoint?.watchEndpoint?.videoId ??
            item?.overlay?.content?.music_play_button_renderer
              ?.play_navigation_endpoint?.watch_endpoint?.video_id ??
            item?.id ??
            ''
          if (!videoId) continue

          // Grab playlist_id from the track's watch endpoint (first one wins).
          // youtubei.js returns parsed objects: item.endpoint is a NavigationEndpoint
          // with payload = { videoId, playlistId, params, ... } (camelCase).
          // Also check raw snake_case paths as fallback.
          if (!albumPlaylistId) {
            albumPlaylistId =
              // Parsed youtubei.js path (most reliable)
              item?.endpoint?.payload?.playlistId ??
              // Raw JSON paths (fallback for different youtubei.js versions)
              item?.navigation_endpoint?.watch_endpoint?.playlist_id ??
              item?.navigationEndpoint?.watchEndpoint?.playlistId ??
              item?.overlay?.content?.music_play_button_renderer
                ?.play_navigation_endpoint?.watch_endpoint?.playlist_id ??
              // Overlay parsed path
              item?.overlay?.content?.endpoint?.payload?.playlistId ??
              undefined
            if (albumPlaylistId) {
              log(`Album playlistId found from track endpoint: "${albumPlaylistId}"`)
            }
          }

          // Extract artist name(s) from subtitle runs.
          // Album track subtitles may contain: "Artist & Feat" or "Album • Artist" etc.
          // Prefer runs with artist browse endpoints (UC prefix), then fall back to
          // non-separator, non-type-label text. Avoid showing the album name as artist.
          const trackArtist = (() => {
            const subtitleNode = item?.subtitle ??
              item?.flex_columns?.[1]?.music_responsive_list_item_flex_column_renderer?.text
            if (!subtitleNode) return artist

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const runs: any[] = subtitleNode?.runs ?? []
            if (runs.length === 0) return getText(subtitleNode) || artist

            // First try: collect runs that link to an artist channel (UC browse endpoint)
            const artistRuns = runs.filter(
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (r: any) => {
                const browseIdVal =
                  r?.endpoint?.browseEndpoint?.browseId ??
                  r?.navigation_endpoint?.browse_endpoint?.browse_id ??
                  ''
                return typeof browseIdVal === 'string' && browseIdVal.startsWith('UC')
              }
            )

            if (artistRuns.length > 0) {
              // Join artist names, preserving separators like " & ", " feat. ", ", "
              const result: string[] = []
              for (let ri = 0; ri < runs.length; ri++) {
                const r = runs[ri]
                const bid =
                  r?.endpoint?.browseEndpoint?.browseId ??
                  r?.navigation_endpoint?.browse_endpoint?.browse_id ??
                  ''
                const isArtist = typeof bid === 'string' && bid.startsWith('UC')
                const isSep = /^[\s,&·•]+$/.test(r?.text ?? '')
                if (isArtist) {
                  result.push(r.text)
                } else if (isSep && result.length > 0 && ri < runs.length - 1) {
                  // Keep separators between artist names
                  result.push(r.text)
                }
              }
              // Trim trailing separators
              while (result.length > 0 && /^[\s,&·•]+$/.test(result[result.length - 1])) {
                result.pop()
              }
              const joined = result.join('').trim()
              if (joined) return joined
            }

            // Fallback: filter out separator-only runs and type labels (e.g. "Song", "Album", year)
            const textRuns = runs
              .map((r: { text?: string }) => r?.text ?? '')
              .filter((t: string) => t && !/^[\s·•]+$/.test(t) && !/^\d{4}$/.test(t))
              .filter((t: string) => !['Song', 'Album', 'Video', 'EP', 'Single'].includes(t))
            return textRuns.join(' ').trim() || artist
          })()

          const durationSecs: number = item?.duration?.seconds ?? item?.length_seconds ?? 0

          tracks.push({
            videoId,
            title: itemTitle,
            artist: trackArtist,
            thumbnail: getThumb(item) || thumbnail,
            duration: durationSecs,
          })
        } catch (e) {
          err('Error parsing album track', e)
        }
      }

      log(`_getAlbumAsBrowse() — "${title}" by "${artist}", ${tracks.length} tracks, playlistId=${albumPlaylistId ?? '(none)'}`)

      return {
        id: browseId,
        type: 'album',
        title,
        artist,
        thumbnail,
        year,
        trackCount: tracks.length,
        tracks,
        playlistId: albumPlaylistId,
      }
    } catch (e) {
      err(`_getAlbumAsBrowse("${browseId}") failed`, e)
      return null
    }
  }

  private async _getPlaylistAsBrowse(browseId: string, playlistId: string): Promise<BrowseDetail | null> {
    const yt = this.ensureReady()
    log(`_getPlaylistAsBrowse("${playlistId}") — calling yt.music.getPlaylist()...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let playlist = await (yt as any).music.getPlaylist(playlistId)

      if (this.firstPlaylistLog) {
        this.firstPlaylistLog = false
        log(`getPlaylist() first response — top-level keys: ${Object.keys(playlist ?? {}).join(', ')}`)
        log(`getPlaylist() header keys: ${Object.keys(playlist?.header ?? {}).join(', ')}`)
        log(`getPlaylist() contents length: ${(playlist?.contents ?? playlist?.items ?? []).length}`)
        try {
          const firstItem = (playlist?.contents ?? playlist?.items ?? [])[0]
          log(`getPlaylist() first item keys: ${Object.keys(firstItem ?? {}).join(', ')}`)
        } catch { /* noop */ }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const header: any = playlist?.header

      const title = getText(header?.title) || getText(playlist?.title) || 'Playlist'

      // ── Author extraction (shared helper) ──────────────────────────────────
      const artist = await this.extractPlaylistAuthor(header, playlistId)

      // Request high-res thumbnail for the playlist hero (full-width on desktop)
      const HI_RES = 1200
      const thumbnail = getThumb(header, HI_RES) || getThumb(playlist, HI_RES) || ''

      const tracks: Track[] = []

      // Collect items from initial page + all continuation pages
      let page = 0
      while (playlist) {
        const rawItems: unknown[] = playlist?.contents ?? playlist?.items ?? []
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const raw of rawItems as any[]) {
          try {
            if (raw?.type === 'ContinuationItem') continue

            const item =
              raw?.music_responsive_list_item_renderer ??
              raw?.music_two_row_item_renderer ??
              raw

            const itemTitle =
              getText(item?.title) ||
              getText(item?.flex_columns?.[0]?.music_responsive_list_item_flex_column_renderer?.text)
            if (!itemTitle) continue

            const videoId: string =
              item?.navigation_endpoint?.watch_endpoint?.video_id ??
              item?.navigationEndpoint?.watchEndpoint?.videoId ??
              item?.id ??
              ''
            if (!videoId) continue

            const trackArtist =
              getText(item?.subtitle) ||
              (Array.isArray(item?.artists)
                ? item.artists.map((a: { name: string }) => a.name).join(', ')
                : '') ||
              getText(item?.flex_columns?.[1]?.music_responsive_list_item_flex_column_renderer?.text) ||
              ''

            const durationSecs: number = item?.duration?.seconds ?? item?.length_seconds ?? 0

            // Extract setVideoId (needed for playlist removal)
            const setVideoId: string =
              item?.endpoint?.payload?.playlistSetVideoId ??
              item?.playlistSetVideoId ??
              item?.set_video_id ??
              item?.playlist_set_video_id ??
              raw?.playlistSetVideoId ??
              raw?.set_video_id ??
              ''

            tracks.push({
              videoId,
              title: itemTitle,
              artist: trackArtist,
              thumbnail: getThumb(item),
              duration: durationSecs,
              ...(setVideoId ? { setVideoId } : {}),
            })
          } catch (e) {
            err('Error parsing playlist track', e)
          }
        }

        // Fetch next page if continuation exists (safety limit: 20 pages ≈ 2000 tracks)
        if (playlist.has_continuation && page < 20) {
          page++
          log(`_getPlaylistAsBrowse("${playlistId}") — fetching continuation page ${page}...`)
          playlist = await playlist.getContinuation()
        } else {
          break
        }
      }

      log(`_getPlaylistAsBrowse() — "${title}", ${tracks.length} tracks (${page + 1} page(s))`)

      return {
        id: browseId,
        type: 'playlist',
        title,
        artist,
        thumbnail,
        trackCount: tracks.length,
        tracks,
      }
    } catch (e) {
      err(`_getPlaylistAsBrowse("${playlistId}") failed`, e)
      return null
    }
  }

  // ─── LRCLIB — synced lyrics from lrclib.net ──────────────────────────────

  private async fetchLrclib(
    trackName: string,
    artistName: string,
    durationSec?: number,
  ): Promise<Lyrics | null> {
    try {
      // Clean up track name: remove "(feat. ...)", "[Explicit]", etc.
      const cleanTrack = trackName
        .replace(/\s*\(feat\.[^)]*\)/gi, '')
        .replace(/\s*\[.*?\]/g, '')
        .trim()
      // Clean artist: take first artist if comma/&-separated
      const cleanArtist = artistName
        .split(/[,&]/)[0]
        .trim()

      const params = new URLSearchParams({
        track_name: cleanTrack,
        artist_name: cleanArtist,
      })
      if (durationSec && durationSec > 0) {
        params.set('duration', String(Math.round(durationSec)))
      }

      log(`LRCLIB search: track="${cleanTrack}", artist="${cleanArtist}", dur=${durationSec}`)

      const resp = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
        headers: { 'User-Agent': 'Luna Music Desktop v0.1.0' },
      })

      if (!resp.ok) {
        log(`LRCLIB search failed: HTTP ${resp.status}`)
        return null
      }

      const results = await resp.json() as Array<{
        syncedLyrics?: string | null
        plainLyrics?: string | null
        trackName?: string
        artistName?: string
        duration?: number
      }>

      if (!results || results.length === 0) {
        log('LRCLIB: no results')
        return null
      }

      // Find the first result with syncedLyrics
      const synced = results.find((r) => r.syncedLyrics && r.syncedLyrics.length > 0)
      if (synced?.syncedLyrics) {
        const lines = this.parseLRC(synced.syncedLyrics)
        if (lines.length > 0) {
          log(`LRCLIB: found synced lyrics — ${lines.length} lines from "${synced.trackName}" by "${synced.artistName}"`)
          return { synced: true, lines }
        }
      }

      log('LRCLIB: results found but no syncedLyrics available')
      return null
    } catch (e) {
      err('LRCLIB fetch error', e)
      return null
    }
  }

  /** Parse LRC format "[MM:SS.XX] text" into lines with startMs. */
  private parseLRC(lrc: string): Array<{ text: string; startMs: number; endMs?: number }> {
    const lines: Array<{ text: string; startMs: number }> = []
    const lrcLines = lrc.split('\n')

    let skippedLines = 0
    for (const line of lrcLines) {
      // Match [MM:SS.XX] or [MM:SS.XXX] format
      const match = line.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/)
      if (!match) {
        // Also try [M:SS.XX] format (single digit minute)
        const altMatch = line.match(/^\[(\d{1,2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/)
        if (altMatch) {
          const minutes = parseInt(altMatch[1], 10)
          const seconds = parseInt(altMatch[2], 10)
          let centiseconds = parseInt(altMatch[3], 10)
          if (altMatch[3].length === 2) centiseconds *= 10
          const startMs = (minutes * 60 + seconds) * 1000 + centiseconds
          lines.push({ text: altMatch[4].trim(), startMs })
          continue
        }
        skippedLines++
        continue
      }

      const minutes = parseInt(match[1], 10)
      const seconds = parseInt(match[2], 10)
      let centiseconds = parseInt(match[3], 10)
      // If 2 digits, it's centiseconds (multiply by 10); if 3 digits, it's milliseconds
      if (match[3].length === 2) centiseconds *= 10

      const startMs = (minutes * 60 + seconds) * 1000 + centiseconds
      const text = match[4].trim()

      lines.push({ text, startMs })
    }

    log(`parseLRC: ${lrcLines.length} raw lines → ${lines.length} parsed, ${skippedLines} skipped (metadata/empty)`)
    if (lines.length > 0) {
      log(`parseLRC: first="${lines[0].text.substring(0, 30)}" @ ${lines[0].startMs}ms, last="${lines[lines.length - 1].text.substring(0, 30)}" @ ${lines[lines.length - 1].startMs}ms`)
    }

    // Add endMs based on next line's startMs
    return lines.map((l, i) => ({
      ...l,
      endMs: i < lines.length - 1 ? lines[i + 1].startMs : undefined,
    }))
  }

  // ─── getLyrics ────────────────────────────────────────────────────────────

  async getLyrics(
    videoId: string,
    trackName?: string,
    artistName?: string,
    durationSec?: number,
  ): Promise<Lyrics | null> {
    const yt = this.ensureReady()
    log(`getLyrics("${videoId}", track="${trackName}", artist="${artistName}", dur=${durationSec})...`)

    // ── Try LRCLIB first for synced lyrics ──────────────────────────────────
    if (trackName && artistName) {
      const lrcResult = await this.fetchLrclib(trackName, artistName, durationSec)
      if (lrcResult) {
        log(`getLyrics("${videoId}") — LRCLIB returned ${lrcResult.lines.length} synced lines`)
        return lrcResult
      }
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (yt as any).music.getLyrics(videoId)

      if (!result) {
        log(`getLyrics("${videoId}") — result is null/undefined`)
        return null
      }

      // Deep-log the response structure on first call to understand the API shape
      log(`getLyrics("${videoId}") — response top keys: [${Object.keys(result).join(', ')}]`)

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lyricsNode: any = result?.lyrics ?? result

      if (result && 'has_lyrics' in result && result.has_lyrics === false) {
        log(`getLyrics("${videoId}") — has_lyrics: false`)
        return null
      }

      // ── Synced (timed) lyrics — probe multiple known paths ──────────────
      // YouTube Music / youtubei.js has evolved the response structure over time.
      // We check every known location for timed lyrics data.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const timedContents: any[] =
        lyricsNode?.timed_lyrics?.contents ??
        lyricsNode?.timed_lyrics?.timed_lyrics_content?.timed_lyrics_data?.timed_lyrics_data ?? // newer structure
        lyricsNode?.description?.timed_lyrics?.contents ??
        result?.timed_lyrics?.contents ??
        result?.contents?.timed_lyrics?.contents ??
        []

      // Also try: the result itself may have a `synchronized_lyrics_data` field
      // (seen in some youtubei.js versions) or `timedLyrics` (camelCase).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const altTimedData: any[] =
        result?.synchronized_lyrics_data?.lyrics_data ?? // some API versions
        result?.timedLyrics?.contents ?? // camelCase variant
        lyricsNode?.synchronized_lyrics_data?.lyrics_data ??
        []

      const timedSource = timedContents.length > 0 ? timedContents : altTimedData

      if (timedSource.length > 0) {
        log(`getLyrics("${videoId}") — found timed data, first item keys: [${Object.keys(timedSource[0]).join(', ')}]`)

        const lines = timedSource
          .map((item: any) => {
            // Standard structure: { lyric_line: { text }, cue_range: { start_time_milliseconds, end_time_milliseconds } }
            const text =
              item?.lyric_line?.text ??
              item?.text ??
              item?.lyrics ??
              ''
            const startMs =
              item?.cue_range?.start_time_milliseconds ??
              item?.cue_range?.startTimeMilliseconds ??
              item?.start_time_ms ??
              item?.startTimeMs ??
              item?.start ??
              undefined
            const endMs =
              item?.cue_range?.end_time_milliseconds ??
              item?.cue_range?.endTimeMilliseconds ??
              item?.end_time_ms ??
              item?.endTimeMs ??
              item?.end ??
              undefined
            return { text: String(text), startMs, endMs }
          })
          .filter((l: { text: string }) => l.text.length > 0)

        log(`getLyrics("${videoId}") — ${lines.length} synced lines (first startMs: ${lines[0]?.startMs})`)
        return { synced: true, lines }
      }

      // ── Plain-text fallback (no timing available) ─────────────────────────
      const rawText: string =
        getText(lyricsNode?.description) ||
        getText(lyricsNode?.text) ||
        (typeof lyricsNode?.description?.text === 'string' ? lyricsNode.description.text : '') ||
        ''

      if (rawText) {
        const lines = rawText
          .split('\n')
          .map((l: string) => l.trim())
          .filter((l: string) => l.length > 0)
          .map((text: string) => ({ text }))

        log(`getLyrics("${videoId}") — ${lines.length} plain-text lines (no timed data found)`)
        log(`getLyrics("${videoId}") — lyricsNode keys: [${Object.keys(lyricsNode || {}).join(', ')}]`)
        return { synced: false, lines }
      }

      log(`getLyrics("${videoId}") — no lyrics extracted`)
      return null
    } catch (e) {
      err(`getLyrics("${videoId}") failed`, e)
      return null
    }
  }

  // ─── getCurrentUser ────────────────────────────────────────────────────────

  async getCurrentUser(): Promise<YTUserInfo | null> {
    const yt = this.ensureReady()
    log('getCurrentUser()...')

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ytAny = yt as any

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let accountData: any = null

      if (typeof ytAny.account?.getInfo === 'function') {
        accountData = await ytAny.account.getInfo()
      } else if (typeof ytAny.getAccountInfo === 'function') {
        accountData = await ytAny.getAccountInfo()
      } else {
        warn('getCurrentUser() — no account.getInfo method found')
        return null
      }

      if (!accountData) return null

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const firstEntry: any = accountData?.contents?.contents?.[0] ?? null

      if (firstEntry) {
        const name =
          firstEntry?.account_name?.text ??
          getText(firstEntry?.account_name) ??
          ''

        const photoArray = firstEntry?.account_photo
        const avatar =
          Array.isArray(photoArray) && photoArray.length > 0
            ? bestThumb(photoArray)
            : (typeof photoArray?.url === 'string' ? photoArray.url : '')

        if (name || avatar) {
          log(`getCurrentUser() — name="${name}", avatar=${avatar ? 'YES' : 'NO'}`)
          return { name, avatar: avatar || null, email: '', isPremium: false }
        }
      }

      // Fallback: legacy actions path
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let legacyHeader: any = null
      if (Array.isArray(accountData?.actions)) {
        legacyHeader =
          accountData.actions[0]
            ?.open_popup_action
            ?.popup
            ?.multi_page_menu_renderer
            ?.header
            ?.active_account_header_renderer
      }

      const activeHeader =
        legacyHeader ??
        accountData?.active_account_header_renderer ??
        null

      if (activeHeader) {
        const name = getText(activeHeader?.account_name) || getText(activeHeader?.name) || ''
        const email = getText(activeHeader?.email) || ''
        const avatarThumbs =
          activeHeader?.account_photo?.thumbnails ??
          activeHeader?.thumbnails ??
          []
        const avatar = bestThumb(avatarThumbs)

        if (name || email) {
          log(`getCurrentUser() (legacy) — name="${name}"`)
          return { name, email, avatar: avatar || null, isPremium: false }
        }
      }

      warn('getCurrentUser() — could not extract user info')
      return null
    } catch (e) {
      err('getCurrentUser() failed', e)
      return null
    }
  }

  // ─── getTrackInfo ──────────────────────────────────────────────────────────

  async getTrackInfo(videoId: string): Promise<{
    title: string
    artist: string
    albumArt: string
    duration: number
    videoId: string
    artistId: string
    albumBrowseId: string
  } | null> {
    const yt = this.ensureReady()
    log(`getTrackInfo("${videoId}")...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const info = await (yt as any).music.getInfo(videoId)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const basic: any = info?.basic_info ?? {}

      const title: string = basic?.title ?? ''
      const author: string = basic?.author ?? ''
      const duration: number =
        typeof basic?.duration === 'number'
          ? basic.duration
          : parseInt(basic?.duration ?? '0', 10) || 0

      // Artist channel ID — reliably available in basic_info from the InnerTube player endpoint
      const artistId: string = basic?.channel_id ?? ''

      const thumbRaw = basic?.thumbnail
      let albumArt = ''
      if (Array.isArray(thumbRaw)) {
        albumArt = bestThumb(thumbRaw)
      } else if (Array.isArray(thumbRaw?.thumbnails)) {
        albumArt = bestThumb(thumbRaw.thumbnails)
      } else if (typeof thumbRaw?.url === 'string') {
        albumArt = thumbRaw.url
      }

      // Album browse ID — try multiple strategies to find the album this track
      // belongs to (not just any related album):
      //
      // Strategy 1: Direct album property from youtubei.js parsed response
      // Strategy 2: Player overlay / engagement panels
      // Strategy 3: "From the album" section in tabs (most specific)
      // Strategy 4: First MPRE/OLAK in first section of first tab (least specific)
      let albumBrowseId = ''
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const infoAny = info as any

        // Strategy 1: Direct album reference on the info object
        const directAlbumId: string =
          infoAny?.album?.endpoint?.payload?.browseId ??
          infoAny?.album?.id ??
          infoAny?.basic_info?.album?.id ??
          ''
        if (directAlbumId.startsWith('MPRE') || directAlbumId.startsWith('OLAK')) {
          albumBrowseId = directAlbumId
        }

        // Strategy 2: Player overlay / engagement panel album links
        if (!albumBrowseId) {
          const panels: unknown[] = infoAny?.engagement_panels ?? []
          for (const panel of panels) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const pAny = panel as any
            const bid: string =
              pAny?.content?.structured_description_content_entity?.structured_description_content_entity?.structured_description_content?.items?.[0]?.endpoint?.payload?.browseId ??
              pAny?.menu?.items?.[0]?.endpoint?.payload?.browseId ?? ''
            if (bid.startsWith('MPRE') || bid.startsWith('OLAK')) {
              albumBrowseId = bid
              break
            }
          }
        }

        // Strategy 3: Look for a section titled "From the album" / "Albümden" in tabs
        // This is the most reliable tab-based approach since it specifically identifies
        // the track's album, not just any related album.
        if (!albumBrowseId) {
          const tabs: unknown[] = infoAny?.tabs ?? []
          // First pass: find section with album-related title
          for (const tab of tabs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const sections: unknown[] = (tab as any)?.content?.contents ?? []
            for (const section of sections) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const sec = section as any
              // Check section header title for album-related text
              const headerTitle: string = (
                sec?.header?.title?.text ??
                sec?.header?.title?.toString?.() ??
                getText(sec?.header?.title) ??
                ''
              ).toLowerCase()
              const isAlbumSection = /album|albüm|single|single|ep\b/i.test(headerTitle)
              if (isAlbumSection) {
                const items: unknown[] = sec?.contents ?? []
                for (const item of items) {
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const it = item as any
                  const bid: string = it?.endpoint?.payload?.browseId ?? it?.id ?? ''
                  if (bid.startsWith('MPRE') || bid.startsWith('OLAK')) {
                    albumBrowseId = bid
                    break
                  }
                }
                if (albumBrowseId) break
              }
            }
            if (albumBrowseId) break
          }

          // Strategy 4 (fallback): First MPRE/OLAK from first section only
          // Limit to the first section of the first tab to avoid picking up
          // unrelated albums from "Recommended" or "Similar" sections.
          if (!albumBrowseId) {
            const firstTab = tabs[0] as any
            const firstSection = firstTab?.content?.contents?.[0] as any
            const items: unknown[] = firstSection?.contents ?? []
            for (const item of items) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const it = item as any
              const bid: string = it?.endpoint?.payload?.browseId ?? it?.id ?? ''
              if (bid.startsWith('MPRE') || bid.startsWith('OLAK')) {
                albumBrowseId = bid
                break
              }
            }
          }
          log(`getTrackInfo — tabs=${tabs.length}, albumBrowseId="${albumBrowseId}"`)
        }
      } catch {
        // non-critical — album navigation will fall back to search
      }

      log(`getTrackInfo("${videoId}") — title="${title}", artist="${author}", artistId="${artistId}", albumBrowseId="${albumBrowseId}"`)

      if (!title && !author) return null

      const finalArt = albumArt.includes('lh3.googleusercontent.com') || albumArt.includes('ggpht.com')
        ? albumArt.replace(/=w\d+-h\d+(-[a-z0-9]+)*/gi, '=w500-h500-l90-rj')
        : albumArt

      return { title, artist: author, albumArt: finalArt, duration, videoId, artistId, albumBrowseId }
    } catch (e) {
      err(`getTrackInfo("${videoId}") failed`, e)
      return null
    }
  }

  // ─── search ────────────────────────────────────────────────────────────────
  // Runs 4 parallel typed searches (song / album / artist / playlist) so every
  // category is populated regardless of what the default mixed results return.

  private _firstSearchLog = true

  async search(query: string): Promise<SearchResults> {
    const yt = this.ensureReady()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ytAny = yt as any
    log(`search("${query}") — running 4 parallel typed queries...`)

    const result: SearchResults = { songs: [], albums: [], playlists: [], artists: [] }

    const [songRes, albumRes, artistRes, playlistRes] = await Promise.allSettled([
      ytAny.music.search(query, { type: 'song' }),
      ytAny.music.search(query, { type: 'album' }),
      ytAny.music.search(query, { type: 'artist' }),
      ytAny.music.search(query, { type: 'playlist' }),
    ])

    // ── helper: flatten all items from a search response ──────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allItems = (res: any): any[] => {
      const items: any[] = []
      for (const section of res?.contents ?? []) {
        for (const raw of section?.contents ?? []) {
          items.push(raw?.music_responsive_list_item_renderer ?? raw?.music_two_row_item_renderer ?? raw)
        }
      }
      return items
    }

    // ── songs ─────────────────────────────────────────────────────────────────
    if (songRes.status === 'fulfilled') {
      const raw = songRes.value
      if (this._firstSearchLog) {
        log('search() raw song response keys:', Object.keys(raw ?? {}))
        log('search() song first section:', raw?.contents?.[0])
      }
      for (const item of allItems(raw)) {
        const parsed = parseHomeItem(item)
        if (parsed?.videoId) {
          result.songs.push({
            videoId: parsed.videoId,
            title: parsed.title,
            artist: parsed.subtitle,
            thumbnail: parsed.thumbnail,
            duration: item?.duration?.seconds ?? item?.duration_text ? parseDurationText(getText(item?.duration_text) ?? '') : 0,
          })
        }
      }
    } else {
      warn('search() song query failed:', songRes.reason)
    }

    // ── albums ────────────────────────────────────────────────────────────────
    if (albumRes.status === 'fulfilled') {
      const raw = albumRes.value
      if (this._firstSearchLog) {
        log('search() raw album response keys:', Object.keys(raw ?? {}))
        log('search() album first section:', raw?.contents?.[0])
      }
      for (const item of allItems(raw)) {
        const parsed = parseHomeItem(item?.music_two_row_item_renderer ?? item)
        if (parsed) result.albums.push(parsed)
      }
    } else {
      warn('search() album query failed:', albumRes.reason)
    }

    // ── artists ───────────────────────────────────────────────────────────────
    if (artistRes.status === 'fulfilled') {
      const raw = artistRes.value
      if (this._firstSearchLog) {
        log('search() raw artist response keys:', Object.keys(raw ?? {}))
        log('search() artist first section:', raw?.contents?.[0])
      }
      for (const item of allItems(raw)) {
        const parsed = parseHomeItem(item)
        if (parsed) result.artists.push(parsed)
      }
    } else {
      warn('search() artist query failed:', artistRes.reason)
    }

    // ── playlists ─────────────────────────────────────────────────────────────
    if (playlistRes.status === 'fulfilled') {
      const raw = playlistRes.value
      if (this._firstSearchLog) {
        log('search() raw playlist response keys:', Object.keys(raw ?? {}))
        log('search() playlist first section:', raw?.contents?.[0])
      }
      for (const item of allItems(raw)) {
        const parsed = parseHomeItem(item?.music_two_row_item_renderer ?? item)
        if (parsed) result.playlists.push(parsed)
      }
    } else {
      warn('search() playlist query failed:', playlistRes.reason)
    }

    if (this._firstSearchLog) this._firstSearchLog = false

    log(`search("${query}") — songs:${result.songs.length} albums:${result.albums.length} artists:${result.artists.length} playlists:${result.playlists.length}`)
    return result
  }

  // ─── getArtist ────────────────────────────────────────────────────────────

  async getArtist(artistId: string): Promise<ArtistDetail | null> {
    const yt = this.ensureReady()
    log(`getArtist("${artistId}")...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const artist = await (yt as any).music.getArtist(artistId)

      // Log raw structure on first call for discovery
      log(`getArtist("${artistId}") top-level keys:`, Object.keys(artist ?? {}))
      log(`getArtist header keys:`, Object.keys(artist?.header ?? {}))
      const sections: unknown[] = artist?.sections ?? []
      log(`getArtist section count: ${sections.length}`)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const s of sections as any[]) {
        log(`  section type="${s?.type ?? '?'}" title="${getText(s?.title) ?? getText(s?.header?.title) ?? '?'}" items=${s?.contents?.length ?? 0}`)
      }

      // ── header ──────────────────────────────────────────────────────────────
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const header: any = artist?.header ?? {}
      const name =
        getText(header?.title) ||
        getText(header?.name) ||
        ''

      const subscribers =
        getText(header?.subscriber_count) ||
        getText(header?.subscriptions) ||
        getText(header?.subscribers) ||
        ''

      // Artist avatar thumbnail — try all known youtubei.js MusicThumbnail shapes
      const thumbArr =
        header?.thumbnail?.thumbnails ??
        header?.thumbnail?.contents ??
        header?.thumbnail?.music_thumbnail_renderer?.thumbnail?.thumbnails ??
        header?.thumbnail?.music_thumbnail_renderer?.thumbnail?.contents ??
        (Array.isArray(header?.thumbnail) ? header.thumbnail : [])
      const thumbnail = bestThumb(Array.isArray(thumbArr) ? thumbArr : [])

      // Wide banner image — try all known shapes
      const bannerArr =
        header?.banner?.thumbnails ??
        header?.banner?.contents ??
        header?.banner?.music_immersive_header_renderer?.thumbnail?.thumbnails ??
        header?.banner?.music_immersive_header_renderer?.thumbnail?.contents ??
        header?.banner?.thumbnail?.thumbnails ??
        header?.banner?.thumbnail?.contents ??
        (Array.isArray(header?.banner) ? header.banner : [])
      const banner = bestThumb(Array.isArray(bannerArr) ? bannerArr : [])

      const description = getText(artist?.description) ?? ''

      // ── sections ─────────────────────────────────────────────────────────
      const songs: ArtistSong[] = []
      const albums: HomeItem[] = []
      const singles: HomeItem[] = []

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const section of sections as any[]) {
        const sectionTitle = (
          getText(section?.title) ||
          getText(section?.header?.title) ||
          section?.type ||
          ''
        ).toLowerCase()

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const contents: any[] = section?.contents ?? []

        if (sectionTitle.includes('song') || sectionTitle.includes('top track')) {
          // Top songs — up to 5 rows
          for (const raw of contents.slice(0, 5)) {
            try {
              const item = raw?.music_responsive_list_item_renderer ?? raw
              const title =
                getText(item?.title) ||
                getText(item?.flex_columns?.[0]?.music_responsive_list_item_flex_column_renderer?.text) ||
                ''
              if (!title) continue

              const videoId: string =
                item?.navigation_endpoint?.watch_endpoint?.video_id ??
                item?.overlay?.music_item_thumbnail_overlay_renderer?.content?.music_play_button_renderer?.play_navigation_endpoint?.watch_endpoint?.video_id ??
                item?.id ??
                ''
              if (!videoId) continue

              const artist_ =
                getText(item?.subtitle) ||
                getText(item?.flex_columns?.[1]?.music_responsive_list_item_flex_column_renderer?.text) ||
                name

              const durSecs: number =
                item?.duration?.seconds ??
                parseDurationText(
                  getText(item?.fixed_columns?.[0]?.music_responsive_list_item_fixed_column_renderer?.text) ?? '',
                )

              songs.push({
                videoId,
                title,
                artist: artist_,
                duration: durSecs,
                thumbnail: getThumb(item),
              })
            } catch (e) {
              warn('getArtist: error parsing song item', e)
            }
          }
        } else if (sectionTitle.includes('album')) {
          for (const raw of contents) {
            const parsed = parseHomeItem(raw?.music_two_row_item_renderer ?? raw)
            if (parsed) albums.push(parsed)
          }
        } else if (sectionTitle.includes('single') || sectionTitle.includes('ep')) {
          for (const raw of contents) {
            const parsed = parseHomeItem(raw?.music_two_row_item_renderer ?? raw)
            if (parsed) singles.push(parsed)
          }
        }
      }

      return { artistId, name, description, subscribers, thumbnail, banner, songs, albums, singles }
    } catch (e) {
      err(`getArtist("${artistId}") failed`, e)
      return null
    }
  }

  // ─── addVideoToPlaylist ───────────────────────────────────────────────────
  // Uses actions.execute() directly (bypasses the logged_in pre-check in
  // PlaylistManager.addVideos). Reads the JSON body to detect server-side errors.

  async addVideoToPlaylist(videoId: string, playlistId: string): Promise<boolean> {
    const yt = this.ensureReady()
    // Strip VL prefix — PlaylistManager wants the raw playlist ID (PLxxxx)
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    log(`addVideoToPlaylist("${videoId}", "${pid}")...`)
    try {
      // Use the same high-level PlaylistManager API as removeVideos() to keep parity.
      // Returns { playlist_id, action_result } on success; throws on auth/network error.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (yt as any).playlist.addVideos(pid, [videoId])
      log(`addVideoToPlaylist — result:`, JSON.stringify(result?.action_result ?? result))
      return true
    } catch (e) {
      err(`addVideoToPlaylist("${videoId}", "${pid}") failed`, e)
      return false
    }
  }

  // ─── removeFromPlaylist ───────────────────────────────────────────────────
  // youtubei.js v17: yt.playlist.removeVideos(playlist_id, video_ids[])
  // With use_set_video_ids=false, it accepts plain videoIds.

  async removeFromPlaylist(videoId: string, playlistId: string): Promise<boolean> {
    const yt = this.ensureReady()
    const pid = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
    log(`removeFromPlaylist("${videoId}", "${pid}")...`)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (yt as any).playlist.removeVideos(pid, [videoId])
      log(`removeFromPlaylist — success`)
      return true
    } catch (e) {
      err(`removeFromPlaylist("${videoId}", "${pid}") failed`, e)
      return false
    }
  }

  // ─── getUpNext ────────────────────────────────────────────────────────────

  async getUpNext(videoId: string): Promise<QueueItem[]> {
    const yt = this.ensureReady()
    log(`getUpNext("${videoId}")...`)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const info = await (yt as any).music.getInfo(videoId)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const upNextItems: any[] = info?.up_next?.contents ?? info?.related?.contents ?? []

      const queue: QueueItem[] = []
      for (const raw of upNextItems) {
        try {
          const item = raw?.music_responsive_list_item_renderer ?? raw
          const title =
            getText(item?.title) ||
            getText(item?.flex_columns?.[0]?.music_responsive_list_item_flex_column_renderer?.text)
          if (!title) continue

          const vid: string =
            item?.navigation_endpoint?.watch_endpoint?.video_id ??
            item?.id ??
            ''
          if (!vid) continue

          const artist =
            getText(item?.subtitle) ||
            getText(item?.flex_columns?.[1]?.music_responsive_list_item_flex_column_renderer?.text) ||
            ''

          queue.push({
            videoId: vid,
            title,
            artist,
            thumbnail: getThumb(item),
            duration: item?.duration?.seconds ?? 0,
          })
        } catch (e) {
          err('Error parsing up-next item', e)
        }
      }

      log(`getUpNext("${videoId}") — ${queue.length} items`)
      return queue
    } catch (e) {
      err(`getUpNext("${videoId}") failed`, e)
      return []
    }
  }
}

// ─── Lyrics → LyricsLine[] converter ─────────────────────────────────────────

export function lyricsToLines(lyrics: Lyrics | null): LyricsLine[] {
  if (!lyrics) {
    console.log('[lyricsToLines] Input is null — returning []')
    return []
  }

  console.log(`[lyricsToLines] synced=${lyrics.synced}, rawLines=${lyrics.lines.length}`)

  // For synced lyrics, keep empty lines (they represent instrumental gaps
  // and are needed for correct timing). For plain-text, filter them out.
  const filtered = lyrics.synced
    ? lyrics.lines
    : lyrics.lines.filter((l) => l.text.trim().length > 0)

  const result = filtered.map((l) => ({
    text: l.text,
    isActive: false,
    isPast: false,
    startTimeMs: l.startMs,
  }))

  // Debug: verify startTimeMs mapping
  if (lyrics.synced) {
    const withTs = result.filter(l => l.startTimeMs !== undefined)
    const withoutTs = result.filter(l => l.startTimeMs === undefined)
    console.log(`[lyricsToLines] Output: ${result.length} lines, ${withTs.length} with timestamps, ${withoutTs.length} without`)

    // Check for undefined/NaN startMs values (data corruption)
    const badTimestamps = result.filter(l => l.startTimeMs !== undefined && (isNaN(l.startTimeMs) || l.startTimeMs < 0))
    if (badTimestamps.length > 0) {
      console.error(`[lyricsToLines] BAD TIMESTAMPS: ${badTimestamps.length} lines have NaN or negative startTimeMs!`, badTimestamps.slice(0, 3))
    }

    // Verify monotonic ordering (timestamps should increase)
    let nonMonotonic = 0
    for (let i = 1; i < result.length; i++) {
      const prev = result[i - 1].startTimeMs
      const curr = result[i].startTimeMs
      if (prev !== undefined && curr !== undefined && curr < prev) {
        nonMonotonic++
      }
    }
    if (nonMonotonic > 0) {
      console.warn(`[lyricsToLines] NON-MONOTONIC: ${nonMonotonic} lines have out-of-order timestamps`)
    }
  }

  return result
}
