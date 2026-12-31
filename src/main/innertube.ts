import { BrowserWindow, WebContents } from 'electron'
import type { HomeFeedSection, HomeFeedCard, UserInfo } from '../shared/types'

// ─── InnerTube Response Parser ────────────────────────────────────────────────
// Parses YouTube Music's internal API responses and pushes structured data
// to the renderer via the main BrowserWindow.
//
// Endpoints we intercept:
//   browse               → home feed, album/playlist/artist pages
//   next                 → queue, lyrics tab
//   player               → track details, thumbnails, duration
//   account/account_menu → user name, avatar, email
//
// This is the primary data source. DOM scraping remains as fallback.

// ─── State ────────────────────────────────────────────────────────────────────

let _win: BrowserWindow | null = null
let _ytmWebContents: WebContents | null = null

// Tracks first-fire for verbose structure logging
const _firstFire = new Set<string>()

// ─── Init ─────────────────────────────────────────────────────────────────────

export function initInnerTubeParser(win: BrowserWindow): void {
  _win = win
  console.log('[InnerTube] Parser hazır')
}

export function setYtmWebContents(wc: WebContents): void {
  _ytmWebContents = wc
}

// ─── Page-Context Injector Script ─────────────────────────────────────────────
// This script is injected into YTM's page JS context (not the preload isolated
// world) via webContents.executeJavaScript() on every did-finish-load.
//
// It overrides window.fetch and XMLHttpRequest in the PAGE's context so it can
// see all InnerTube API calls. Results are sent via window.postMessage to the
// preload bridge listener (see preload-ytm.ts).
//
// Guard: __lunaInterceptorInstalled__ prevents double-injection on SPA navigation.

export function getInnerTubeInjectorScript(): string {
  return /* javascript */ `
(function() {
  // ── Guard: don't install twice ──────────────────────────────────────────────
  if (window.__lunaInterceptorInstalled__) {
    console.log('[Luna InnerTube] Interceptor already installed, skipping');
    return;
  }
  window.__lunaInterceptorInstalled__ = true;

  // ── Endpoints to intercept ───────────────────────────────────────────────────
  var TARGETS = [
    '/youtubei/v1/browse',
    '/youtubei/v1/next',
    '/youtubei/v1/player',
    '/youtubei/v1/account/account_menu'
  ];

  function isTarget(url) {
    return typeof url === 'string' && TARGETS.some(function(t) { return url.indexOf(t) !== -1; });
  }

  function extractEndpoint(url) {
    var m = url.match(/\\/youtubei\\/v1\\/([^?#]+)/);
    return m ? m[1] : url;
  }

  function relay(endpoint, url, data) {
    window.postMessage({ __type: '__luna_innertube__', endpoint: endpoint, url: url, data: data }, '*');
  }

  // ── Fetch override ──────────────────────────────────────────────────────────
  var _fetch = window.fetch;
  window.fetch = function() {
    var args = arguments;
    // STEP 2 — unconditional log: fires for EVERY fetch call in page context
    var _reqUrl = typeof args[0] === 'string' ? args[0]
      : (args[0] && args[0].url) ? args[0].url
      : String(args[0]);
    console.log('[PAGE CONTEXT] Fetch called with:', _reqUrl.substring(0, 120));
    return _fetch.apply(this, args).then(function(response) {
      try {
        var url = _reqUrl;
        if (isTarget(url)) {
          var endpoint = extractEndpoint(url);
          // STEP 4 — log every step of the intercept + postMessage path
          console.log('[PAGE CONTEXT] YouTube API detected:', url);
          response.clone().json().then(function(data) {
            console.log('[PAGE CONTEXT] About to postMessage for endpoint:', endpoint);
            relay(endpoint, url, data);
            console.log('[PAGE CONTEXT] postMessage sent for endpoint:', endpoint);
          }).catch(function(err) {
            console.error('[Luna InnerTube] fetch JSON parse error:', err);
          });
        }
      } catch(e) {
        console.error('[Luna InnerTube] fetch intercept error:', e);
      }
      return response;
    });
  };

  // XHR override intentionally removed — it caused 'Failed to construct
  // XMLHttpRequest' errors that broke YouTube Music's own XHR calls.
  // InnerTube API calls go through fetch on modern YTM, so the fetch
  // override above is sufficient.

  console.log('[Luna InnerTube] Interceptor installed (fetch only — XHR override removed)');

  // ── STEP 1: verify fetch override is wired into this page context ─────────────
  window.__lunaTest = true;
  console.log('[PAGE CONTEXT] Fetch override installed, window.fetch is:', window.fetch.toString().substring(0, 100));
  setTimeout(function() {
    fetch('https://music.youtube.com/favicon.ico')
      .then(function() { console.log('[PAGE CONTEXT] Test fetch completed — override should have fired above'); })
      .catch(function(e) { console.log('[PAGE CONTEXT] Test fetch error (ok — override still fired):', String(e).substring(0, 80)); });
  }, 3000);
})();
`
}

// ─── Inject into ytmView page context ────────────────────────────────────────

export function injectInnerTubeInterceptor(webContents: WebContents): void {
  if (webContents.isDestroyed()) return
  const script = getInnerTubeInjectorScript()
  webContents.executeJavaScript(script).then(() => {
    console.log('[InnerTube] Interceptor script injected into page context')
  }).catch((err: unknown) => {
    console.error('[InnerTube] Failed to inject interceptor:', err)
  })
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function send(channel: string, data: unknown): void {
  if (!_win || _win.isDestroyed()) return
  _win.webContents.send(channel, data)
}

function itLog(msg: string): void {
  console.log('[InnerTube]', msg)
}

function itWarn(msg: string): void {
  console.warn('[InnerTube]', msg)
}

/**
 * Programmatically trigger a browse call from the YTM page context.
 * Used to lazy-load the lyrics tab content when the `next` response only
 * includes an endpoint reference but no content.
 */
function triggerLyricsBrowse(browseId: string): void {
  if (!_ytmWebContents || _ytmWebContents.isDestroyed()) {
    itLog('triggerLyricsBrowse: no ytmWebContents available')
    return
  }

  itLog(`triggerLyricsBrowse: fetching browseId="${browseId}"`)

  // Execute a fetch call in the page context using YTM's own session/cookies.
  // The fetch interceptor we installed will capture the response and route it
  // through handleBrowse → parseLyricsTab.
  // Sanitize browseId to prevent injection
  const safeBrowseId = browseId.replace(/[^a-zA-Z0-9_-]/g, '')

  const script = `
    (function() {
      try {
        var bid = '${safeBrowseId}';
        var cfg = (typeof ytcfg !== 'undefined' && ytcfg && ytcfg.data_) ? ytcfg.data_ : {};
        var apiKey = cfg.INNERTUBE_API_KEY || 'AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30';
        var body = {
          browseId: bid,
          context: {
            client: {
              clientName: cfg.INNERTUBE_CLIENT_NAME || 'WEB_REMIX',
              clientVersion: cfg.INNERTUBE_CLIENT_VERSION || '1.20230101.01.00',
              hl: cfg.HL || 'en',
              gl: cfg.GL || 'US'
            }
          }
        };

        console.log('[Luna] Triggering lyrics browse:', bid);

        fetch('https://music.youtube.com/youtubei/v1/browse?key=' + apiKey + '&prettyPrint=false', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          credentials: 'include'
        }).then(function(r) {
          console.log('[Luna] Lyrics browse status:', r.status);
        }).catch(function(e) {
          console.warn('[Luna] Lyrics browse fetch failed:', e);
        });
      } catch(e) {
        console.warn('[Luna] Lyrics browse script error:', e);
      }
    })();
    void 0;
  `

  _ytmWebContents.executeJavaScript(script).catch((err: unknown) => {
    console.error('[InnerTube] triggerLyricsBrowse injection error:', err)
  })
}

/** Log the top-level structure of a response the first time each endpoint fires. */
function logStructure(endpoint: string, data: unknown): void {
  if (_firstFire.has(endpoint)) return
  _firstFire.add(endpoint)

  const d = data as Record<string, unknown>
  const topKeys = Object.keys(d)
  itLog(`─── STRUCTURE: ${endpoint} ───`)
  itLog(`  top-level keys: [${topKeys.join(', ')}]`)

  if (d.contents && typeof d.contents === 'object') {
    itLog(`  contents keys: [${Object.keys(d.contents as object).join(', ')}]`)
  }
  if (d.actions && Array.isArray(d.actions)) {
    itLog(`  actions[0] keys: [${Object.keys((d.actions as object[])[0] ?? {}).join(', ')}]`)
  }
  if (d.responseContext && typeof d.responseContext === 'object') {
    itLog(`  responseContext keys: [${Object.keys(d.responseContext as object).join(', ')}]`)
  }
}

/** Get the highest-res thumbnail from a YTM thumbnails array. */
function bestThumb(thumbnails: { url: string; width?: number; height?: number }[]): string {
  if (!thumbnails || thumbnails.length === 0) return ''
  // Sort by area descending, pick largest
  const sorted = [...thumbnails].sort(
    (a, b) => ((b.width ?? 0) * (b.height ?? 0)) - ((a.width ?? 0) * (a.height ?? 0))
  )
  const url = sorted[0]?.url ?? ''
  // Upgrade to 400x400 for Google-hosted images
  if (url.includes('lh3.googleusercontent.com') || url.includes('ggpht.com')) {
    return url.replace(/=w\d+-h\d+(-[a-z0-9]+)*/gi, '=w400-h400-l90-rj')
  }
  return url
}

// ─── Main Router ──────────────────────────────────────────────────────────────

export function handleInnerTubeResponse(
  endpoint: string,
  url: string,
  data: unknown
): void {
  itLog(`Response received: ${endpoint}`)
  logStructure(endpoint, data)

  switch (endpoint) {
    case 'browse':
      handleBrowse(url, data)
      break
    case 'next':
      handleNext(url, data)
      break
    case 'player':
      handlePlayer(url, data)
      break
    case 'account/account_menu':
      handleAccountMenu(data)
      break
    default:
      // Log but don't process other endpoints
      itLog(`Unhandled endpoint: ${endpoint}`)
  }
}

// ─── Browse Handler ───────────────────────────────────────────────────────────

function handleBrowse(url: string, data: unknown): void {
  const d = data as Record<string, unknown>

  // Detect what kind of browse response this is
  // browseId is usually embedded in the request body, but we can also infer from URL
  const browseId = extractBrowseId(d)
  itLog(`Browse browseId: "${browseId || 'unknown (likely home)'}"`)

  if (!browseId || browseId === 'FEmusic_home') {
    parseHomeFeed(d)
  } else if (
    browseId.startsWith('MPRE') ||
    browseId.startsWith('OLAK') ||
    browseId.startsWith('MPREb_')
  ) {
    itLog(`Album browse: ${browseId} — not parsed yet`)
  } else if (browseId.startsWith('VL') || browseId.startsWith('PL')) {
    itLog(`Playlist browse: ${browseId} — not parsed yet`)
  } else if (browseId.startsWith('UC') || browseId.startsWith('FEmusic_library')) {
    itLog(`Library/artist browse: ${browseId} — not parsed yet`)
  } else if (browseId.startsWith('MPLYt_')) {
    itLog(`Lyrics browse response: ${browseId}`)
  } else {
    itLog(`Unknown browse type: ${browseId}`)
  }

  // Also check if this browse response IS a lyrics response
  // (YouTube Music fetches lyrics via browse when the lyrics tab is clicked)
  const contents = d.contents as Record<string, unknown> | undefined
  if (contents) {
    itLog(`Browse contents keys: [${Object.keys(contents).join(', ')}]`)

    // Direct timedLyricsRenderer or musicDescriptionShelfRenderer at top level
    if (contents.timedLyricsRenderer || contents.musicDescriptionShelfRenderer) {
      itLog('Browse response contains lyrics content directly')
      parseLyricsTab({ content: contents } as Record<string, unknown>)
    }

    // Wrapped in sectionListRenderer
    const sectionList = contents.sectionListRenderer as Record<string, unknown> | undefined
    if (sectionList) {
      itLog(`Browse sectionListRenderer keys: [${Object.keys(sectionList).join(', ')}]`)
      const sectionContents = (sectionList.contents as unknown[]) ?? []
      for (const sc of sectionContents) {
        const section = sc as Record<string, unknown>
        itLog(`Browse sectionList item keys: [${Object.keys(section).join(', ')}]`)
        if (section.musicDescriptionShelfRenderer || section.timedLyricsRenderer) {
          itLog('Browse response: found lyrics in sectionListRenderer')
          parseLyricsTab({ content: section } as Record<string, unknown>)
          break
        }
      }
    }
  }
}

function extractBrowseId(data: Record<string, unknown>): string {
  // Try responseContext first
  try {
    const ctx = data.responseContext as Record<string, unknown>
    const params = (ctx?.serviceTrackingParams as { params?: { key: string; value: string }[] }[]) ?? []
    for (const entry of params) {
      const idParam = (entry.params ?? []).find((p) => p.key === 'browse_id')
      if (idParam?.value) return idParam.value
    }
  } catch { /* ignore */ }

  // Try header
  try {
    const header = (data as Record<string, unknown>).header as Record<string, unknown>
    if (header?.musicImmersiveHeaderRenderer) return 'artist_header'
    if (header?.musicDetailHeaderRenderer) return 'album_header'
  } catch { /* ignore */ }

  return ''
}

// ─── Home Feed Parser ─────────────────────────────────────────────────────────

function parseHomeFeed(data: Record<string, unknown>): void {
  const sections: HomeFeedSection[] = []

  try {
    // Navigate to contents
    const tabs = (data.contents as Record<string, unknown>)
      ?.singleColumnBrowseResultsRenderer as Record<string, unknown>
    const tabList = (tabs?.tabs as unknown[]) ?? []

    if (tabList.length === 0) {
      itWarn('Home feed: no tabs found in browse response')
      return
    }

    const firstTab = tabList[0] as Record<string, unknown>
    const tabContent = (firstTab?.tabRenderer as Record<string, unknown>)
      ?.content as Record<string, unknown>
    const sectionList = tabContent?.sectionListRenderer as Record<string, unknown>
    const contents = (sectionList?.contents as unknown[]) ?? []

    itLog(`Home feed: ${contents.length} raw sections`)

    for (const rawSection of contents) {
      const section = rawSection as Record<string, unknown>

      const shelf = (
        section.musicCarouselShelfRenderer ??
        section.musicImmersiveCarouselShelfRenderer ??
        section.musicDescriptionShelfRenderer
      ) as Record<string, unknown> | undefined

      if (!shelf) continue

      const header = shelf.header as Record<string, unknown> | undefined
      const headerRenderer = (
        header?.musicCarouselShelfBasicHeaderRenderer ??
        header?.musicImmersiveCarouselShelfBasicHeaderRenderer
      ) as Record<string, unknown> | undefined

      const titleRuns = (headerRenderer?.title as Record<string, unknown>)
        ?.runs as { text: string }[] | undefined
      const sectionTitle = titleRuns?.[0]?.text ?? ''

      if (!sectionTitle) continue

      const shelfContents = (shelf.contents as unknown[]) ?? []
      const items: HomeFeedCard[] = []

      for (const rawItem of shelfContents) {
        const item = rawItem as Record<string, unknown>
        const card = parseTwoRowItem(item.musicTwoRowItemRenderer as Record<string, unknown>)
          ?? parseResponsiveListItem(item.musicResponsiveListItemRenderer as Record<string, unknown>)

        if (card) items.push(card)
      }

      if (items.length > 0) {
        sections.push({ title: sectionTitle, items })
      }
    }

    itLog(`Home feed: parsed ${sections.length} sections with ${sections.reduce((a, s) => a + s.items.length, 0)} total cards`)

    if (sections.length > 0) {
      send('home-feed:update', sections)
      itLog('home-feed:update sent to renderer')
    } else {
      itWarn('Home feed: parsed 0 sections — response may have different structure')
    }
  } catch (e) {
    console.error('[InnerTube] Home feed parse error:', e)
  }
}

function parseTwoRowItem(item: Record<string, unknown> | undefined): HomeFeedCard | null {
  if (!item) return null

  try {
    // Thumbnail
    const thumbRenderer = (item.thumbnailRenderer as Record<string, unknown>)
      ?.musicThumbnailRenderer as Record<string, unknown>
    const thumbList = ((thumbRenderer?.thumbnail as Record<string, unknown>)
      ?.thumbnails as { url: string; width?: number; height?: number }[]) ?? []
    const thumbnail = bestThumb(thumbList)

    // Title
    const titleRuns = (item.title as Record<string, unknown>)?.runs as { text: string }[] | undefined
    const title = titleRuns?.[0]?.text ?? ''
    if (!title) return null

    // Subtitle — join all runs
    const subRuns = (item.subtitle as Record<string, unknown>)?.runs as { text: string }[] | undefined
    const subtitle = (subRuns ?? []).map((r) => r.text).join('')

    // Navigation endpoint
    const navEndpoint = item.navigationEndpoint as Record<string, unknown> | undefined
    const browseId = (navEndpoint?.browseEndpoint as Record<string, unknown>)?.browseId as string | undefined
    const videoId = (navEndpoint?.watchEndpoint as Record<string, unknown>)?.videoId as string | undefined

    // Play button overlay endpoint (for playlist/album play)
    const overlayContent = (
      (item.thumbnailOverlay as Record<string, unknown>)
        ?.musicItemThumbnailOverlayRenderer as Record<string, unknown>
    )?.content as Record<string, unknown>
    const playNavEndpoint = (
      (overlayContent?.musicPlayButtonRenderer as Record<string, unknown>)
        ?.playNavigationEndpoint as Record<string, unknown>
    )
    const playlistId = (
      (playNavEndpoint?.watchPlaylistEndpoint as Record<string, unknown>)?.playlistId ??
      (navEndpoint?.watchPlaylistEndpoint as Record<string, unknown>)?.playlistId
    ) as string | undefined

    // Build URL
    let url = ''
    if (videoId && playlistId) {
      url = `https://music.youtube.com/watch?v=${videoId}&list=${playlistId}`
    } else if (videoId) {
      url = `https://music.youtube.com/watch?v=${videoId}`
    } else if (browseId) {
      url = `https://music.youtube.com/browse/${browseId}`
    }

    return { title, subtitle, thumbnail, url }
  } catch {
    return null
  }
}

function parseResponsiveListItem(item: Record<string, unknown> | undefined): HomeFeedCard | null {
  if (!item) return null

  try {
    // Thumbnail
    const thumbRenderer = (item.thumbnail as Record<string, unknown>)
      ?.musicThumbnailRenderer as Record<string, unknown>
    const thumbList = ((thumbRenderer?.thumbnail as Record<string, unknown>)
      ?.thumbnails as { url: string; width?: number; height?: number }[]) ?? []
    const thumbnail = bestThumb(thumbList)

    // Title — in flexColumns[0]
    const flexCols = (item.flexColumns as unknown[]) ?? []
    const col0 = flexCols[0] as Record<string, unknown>
    const titleRuns = (
      (col0?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown>)
        ?.text as Record<string, unknown>
    )?.runs as { text: string; navigationEndpoint?: Record<string, unknown> }[] | undefined

    const title = titleRuns?.[0]?.text ?? ''
    if (!title) return null

    // Subtitle — in flexColumns[1]
    const col1 = flexCols[1] as Record<string, unknown> | undefined
    const subRuns = (
      (col1?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown>)
        ?.text as Record<string, unknown>
    )?.runs as { text: string }[] | undefined
    const subtitle = (subRuns ?? []).map((r) => r.text).join('')

    // Navigation
    const navEndpoint = item.navigationEndpoint as Record<string, unknown> | undefined
    const videoId = (navEndpoint?.watchEndpoint as Record<string, unknown>)?.videoId as string | undefined
    const browseId = (navEndpoint?.browseEndpoint as Record<string, unknown>)?.browseId as string | undefined

    // playlist item data
    const itemData = item.playlistItemData as Record<string, unknown> | undefined
    const itemVideoId = itemData?.videoId as string | undefined

    const resolvedVideoId = videoId ?? itemVideoId

    let url = ''
    if (resolvedVideoId) {
      url = `https://music.youtube.com/watch?v=${resolvedVideoId}`
    } else if (browseId) {
      url = `https://music.youtube.com/browse/${browseId}`
    }

    return { title, subtitle, thumbnail, url }
  } catch {
    return null
  }
}

// ─── Next Handler (Queue + Lyrics) ───────────────────────────────────────────

function handleNext(_url: string, data: unknown): void {
  const d = data as Record<string, unknown>

  try {
    const tabbedRenderer = (
      (d.contents as Record<string, unknown>)
        ?.singleColumnMusicWatchNextResultsRenderer as Record<string, unknown>
    )?.tabbedRenderer as Record<string, unknown>

    const watchNextTabs = (
      tabbedRenderer?.watchNextTabbedResultsRenderer as Record<string, unknown>
    )?.tabs as unknown[]

    if (!watchNextTabs || watchNextTabs.length === 0) {
      itWarn('Next response: no tabs found')
      return
    }

    itLog(`Next response: ${watchNextTabs.length} tabs`)

    // Tab 0 = Up Next queue
    // Tab 1 = Lyrics (may be a lyrics endpoint)
    // Tab 2 = Related

    for (let i = 0; i < watchNextTabs.length; i++) {
      const tab = watchNextTabs[i] as Record<string, unknown>
      const tabRenderer = tab.tabRenderer as Record<string, unknown> | undefined
      const tabTitle = (tabRenderer?.title as string) ?? ''
      itLog(`  tab[${i}]: "${tabTitle}"`)

      if (
        tabTitle.toLowerCase().includes('lyric') ||
        tabTitle.toLowerCase().includes('şarkı söz')
      ) {
        itLog(`  lyrics tab keys: [${Object.keys(tabRenderer ?? {}).join(', ')}]`)
        const hasContent = !!(tabRenderer?.content)
        const hasEndpoint = !!(tabRenderer?.endpoint)
        itLog(`  lyrics tab hasContent: ${hasContent}, hasEndpoint: ${hasEndpoint}`)

        if (hasContent) {
          parseLyricsTab(tabRenderer)
        } else if (hasEndpoint) {
          // Lyrics tab is lazy-loaded — extract browseId and log it.
          // We'll trigger a programmatic browse after a short delay to avoid
          // interfering with YTM's initial page load.
          const endpoint = tabRenderer?.endpoint as Record<string, unknown> | undefined
          const browseEp = endpoint?.browseEndpoint as Record<string, unknown> | undefined
          const browseId = (browseEp?.browseId as string) ?? ''
          itLog(`  lyrics tab endpoint: ${JSON.stringify(endpoint).slice(0, 300)}`)
          if (browseId) {
            itLog(`  lyrics browseId: ${browseId} — scheduling programmatic browse`)
            setTimeout(() => triggerLyricsBrowse(browseId), 2000)
          } else {
            itLog('  lyrics tab: no browseId found in endpoint')
          }
        }
      }
    }
  } catch (e) {
    console.error('[InnerTube] Next response parse error:', e)
  }
}

function parseLyricsTab(tabRenderer: Record<string, unknown> | undefined): void {
  if (!tabRenderer) return

  try {
    const content = tabRenderer.content as Record<string, unknown> | undefined
    if (!content) {
      itLog('Lyrics tab: no content (may need to click the tab to load)')
      return
    }

    itLog(`Lyrics tab content keys: [${Object.keys(content).join(', ')}]`)

    // Try musicDescriptionShelfRenderer (plain lyrics)
    const descShelf = content.musicDescriptionShelfRenderer as Record<string, unknown> | undefined
    if (descShelf) {
      const runs = (descShelf.description as Record<string, unknown>)
        ?.runs as { text: string }[] | undefined
      if (runs && runs.length > 0) {
        const lyricsText = runs.map((r) => r.text).join('')
        const lines = lyricsText
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.length > 0)
          .map((text) => ({ text, isActive: false, isPast: false }))

        itLog(`Lyrics: ${lines.length} lines (plain)`)
        send('lyrics:update', lines)
        return
      }
    }

    // Try timedLyricsRenderer (synced lyrics)
    const timedRenderer = content.timedLyricsRenderer as Record<string, unknown> | undefined
    if (timedRenderer) {
      itLog(`timedLyricsRenderer keys: [${Object.keys(timedRenderer).join(', ')}]`)
      const contents = (timedRenderer.contents as unknown[]) ?? []

      // Log first item's structure for discovery
      if (contents.length > 0) {
        itLog(`timedLyrics first item keys: [${Object.keys(contents[0] as Record<string, unknown>).join(', ')}]`)
        itLog(`timedLyrics first item: ${JSON.stringify(contents[0]).slice(0, 500)}`)
      }

      const lines = contents.map((item) => {
        const it = item as Record<string, unknown>
        const lyricRuns = (it.lyricLine as Record<string, unknown>)
          ?.runs as { text: string }[] | undefined
        const text = lyricRuns?.map((r) => r.text).join('') ?? ''

        // Extract timing from cueRange — YouTube Music InnerTube format
        const cueRange = it.cueRange as Record<string, unknown> | undefined
        const startTimeMs = cueRange
          ? Number(cueRange.startTimeMs ?? cueRange.start_time_ms ?? cueRange.startTimeMilliseconds ?? undefined)
          : undefined

        return {
          text,
          isActive: false,
          isPast: false,
          startTimeMs: !isNaN(startTimeMs as number) ? startTimeMs : undefined,
        }
      }).filter((l) => l.text.length > 0)

      itLog(`Lyrics: ${lines.length} lines (synced), first startTimeMs: ${lines[0]?.startTimeMs}`)
      send('lyrics:update', lines)
    }
  } catch (e) {
    console.error('[InnerTube] Lyrics parse error:', e)
  }
}

// ─── Player Handler ───────────────────────────────────────────────────────────

function handlePlayer(_url: string, data: unknown): void {
  const d = data as Record<string, unknown>

  try {
    const videoDetails = d.videoDetails as Record<string, unknown> | undefined
    if (!videoDetails) {
      itWarn('Player response: no videoDetails')
      return
    }

    const title = videoDetails.title as string ?? ''
    const author = videoDetails.author as string ?? ''
    const durationSecs = parseInt(videoDetails.lengthSeconds as string ?? '0', 10)
    const videoId = videoDetails.videoId as string ?? ''

    const thumbs = (videoDetails.thumbnail as Record<string, unknown>)
      ?.thumbnails as { url: string; width?: number; height?: number }[] ?? []
    const albumArt = bestThumb(thumbs)

    itLog(`Player: "${title}" by "${author}" id="${videoId}" (${durationSecs}s), art: ${albumArt ? 'YES' : 'NO'}`)

    // Push enriched now-playing data to renderer.
    // videoId is included so components can call data.getLyrics(videoId).
    if (title || author) {
      send('innertube:player-details', { title, artist: author, albumArt, duration: durationSecs, videoId })
    }
  } catch (e) {
    console.error('[InnerTube] Player response parse error:', e)
  }
}

// ─── Account Menu Handler ─────────────────────────────────────────────────────

function handleAccountMenu(data: unknown): void {
  const d = data as Record<string, unknown>

  try {
    // Path: actions[0].openPopupAction.popup.multiPageMenuRenderer.header.activeAccountHeaderRenderer
    const actions = d.actions as unknown[] | undefined
    if (!actions || actions.length === 0) {
      itWarn('Account menu: no actions')
      return
    }

    const action0 = actions[0] as Record<string, unknown>
    const popup = (action0.openPopupAction as Record<string, unknown>)
      ?.popup as Record<string, unknown>
    const menuHeader = (popup?.multiPageMenuRenderer as Record<string, unknown>)
      ?.header as Record<string, unknown>
    const accountHeader = menuHeader?.activeAccountHeaderRenderer as Record<string, unknown>

    if (!accountHeader) {
      itWarn('Account menu: no activeAccountHeaderRenderer — user may not be signed in')
      // Try to detect sign-in state from other hints
      send('user-info:update', { name: '', avatar: '', isSignedIn: false })
      return
    }

    const nameRuns = (accountHeader.accountName as Record<string, unknown>)
      ?.runs as { text: string }[] | undefined
    const name = nameRuns?.[0]?.text ?? ''

    const emailRuns = (accountHeader.email as Record<string, unknown>)
      ?.runs as { text: string }[] | undefined
    const email = emailRuns?.[0]?.text ?? ''

    const avatarThumbs = (accountHeader.accountPhoto as Record<string, unknown>)
      ?.thumbnails as { url: string; width?: number; height?: number }[] ?? []
    const avatar = bestThumb(avatarThumbs)

    const userInfo: UserInfo = {
      name,
      avatar,
      isSignedIn: !!(name || avatar),
    }

    itLog(`Account: name="${name}", email="${email}", avatar=${avatar ? 'YES' : 'NO'}, signedIn=${userInfo.isSignedIn}`)
    send('user-info:update', userInfo)
  } catch (e) {
    console.error('[InnerTube] Account menu parse error:', e)
  }
}
