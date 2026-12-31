import type { NowPlaying } from '@shared/types'

// ─── Luna Music — Mini Player UI (Vanilla TypeScript) ────────────────────────
// Performans kritik → React kullanılmıyor.
// window.miniAPI (preload-mini.ts) üzerinden main process ile iletişim kurar.

// ─── DOM Referansları ─────────────────────────────────────────────────────────

const artWrap       = document.getElementById('art-wrap')        as HTMLDivElement
const albumArtEl    = document.getElementById('album-art')       as HTMLImageElement
const artPlaceholder = document.getElementById('art-placeholder') as HTMLDivElement
const trackTitleEl  = document.getElementById('track-title')     as HTMLDivElement
const trackArtistEl = document.getElementById('track-artist')    as HTMLDivElement
const btnPrev       = document.getElementById('btn-prev')        as HTMLButtonElement
const btnPlay       = document.getElementById('btn-play')        as HTMLButtonElement
const btnNext       = document.getElementById('btn-next')        as HTMLButtonElement
const btnClose      = document.getElementById('btn-close')       as HTMLButtonElement
const progressTrack = document.getElementById('progress-track')  as HTMLDivElement
const progressFill  = document.getElementById('progress-fill')   as HTMLDivElement
const iconPlay      = document.getElementById('icon-play')       as SVGElement
const iconPause     = document.getElementById('icon-pause')      as SVGElement

// ─── Durum ────────────────────────────────────────────────────────────────────

let lastAlbumArt = ''
let isFirstRender = true
let currentDuration = 0    // Seek hesabı için — updateUI'dan güncellenir
let isDragging = false     // Progress bar sürükleme durumu

// Yüklenmekte olan albüm kapağının iptal kontrolörü
let artLoadController: { cancelled: boolean } | null = null

// ─── Albüm Kapağı Göster / Gizle ─────────────────────────────────────────────

function showArt(src: string): void {
  albumArtEl.src = src
  albumArtEl.classList.remove('hidden')
  artPlaceholder.classList.add('hidden')
}

function showPlaceholder(): void {
  albumArtEl.classList.add('hidden')
  albumArtEl.src = ''
  artPlaceholder.classList.remove('hidden')
}

// ─── Albüm Kapağı Güncelle ────────────────────────────────────────────────────
//
// URL değiştiğinde geçici bir Image() ile önce yüklenebilirliği doğrular.
// Başarılıysa img.src set eder; başarısızsa placeholder gösterir.
// Hızlı track değişimlerinde önceki yükleme iptal edilir.

function updateAlbumArt(url: string | undefined | null): void {
  const normalizedUrl = url?.trim() ?? ''

  // Geçersiz ya da boş URL → placeholder
  if (!normalizedUrl || normalizedUrl === 'undefined' || normalizedUrl === 'null') {
    if (lastAlbumArt !== '') {
      console.log('[MiniPlayer] albumArt: boş/geçersiz → placeholder')
      lastAlbumArt = ''
      showPlaceholder()
    }
    return
  }

  // Aynı URL — gereksiz yükleme yapma
  if (normalizedUrl === lastAlbumArt) return

  // Önceki yüklemeyi iptal et
  if (artLoadController) {
    artLoadController.cancelled = true
  }

  const ctrl = { cancelled: false }
  artLoadController = ctrl
  lastAlbumArt = normalizedUrl

  console.log(`[MiniPlayer] albumArt yükleniyor: ${normalizedUrl.substring(0, 60)}...`)

  const img = new Image()

  img.onload = () => {
    if (ctrl.cancelled) return
    console.log('[MiniPlayer] albumArt yüklendi ✓')
    showArt(normalizedUrl)
  }

  img.onerror = () => {
    if (ctrl.cancelled) return
    console.warn(`[MiniPlayer] albumArt yüklenemedi — placeholder: ${normalizedUrl.substring(0, 60)}`)
    // Sonraki aynı URL için yeniden deneyebilmek adına sıfırla
    lastAlbumArt = ''
    showPlaceholder()
  }

  img.src = normalizedUrl
}

// ─── UI Güncelleme ────────────────────────────────────────────────────────────

function updateUI(np: NowPlaying): void {
  // ── Şarkı bilgisi ───────────────────────────────────────────────────────
  trackTitleEl.textContent  = np.title  || 'Luna Music'
  trackArtistEl.textContent = np.artist || 'Müzik Bekleniyor...'

  // ── Albüm kapağı ────────────────────────────────────────────────────────
  updateAlbumArt(np.albumArt)

  // ── Oynat / Duraklat ikonu ───────────────────────────────────────────────
  if (np.isPlaying) {
    iconPlay.classList.add('hidden')
    iconPause.classList.remove('hidden')
    btnPlay.title = 'Duraklat'
    btnPlay.setAttribute('aria-label', 'Duraklat')
  } else {
    iconPlay.classList.remove('hidden')
    iconPause.classList.add('hidden')
    btnPlay.title = 'Oynat'
    btnPlay.setAttribute('aria-label', 'Oynat')
  }

  // ── Duration güncelle — seek hesabı için ────────────────────────────────
  currentDuration = np.duration > 0 ? np.duration : 0

  // ── İlerleme çubuğu ─────────────────────────────────────────────────────
  // Sürükleme sırasında dışarıdan gelen tick güncellemelerini yoksay —
  // kullanıcı sürüklediği yere seek ettikten sonra zaten doğru pozisyon gelir.
  if (!isDragging) {
    if (isFirstRender) {
      progressFill.classList.add('no-transition')
      isFirstRender = false
      requestAnimationFrame(() => {
        progressFill.classList.remove('no-transition')
      })
    }

    if (np.duration > 0) {
      const pct = Math.min(100, (np.currentTime / np.duration) * 100)
      progressFill.style.width = `${pct.toFixed(2)}%`
    } else {
      progressFill.style.width = '0%'
    }
  }

  // ARIA: slider değerini güncelle
  const pctInt = np.duration > 0
    ? Math.round((np.currentTime / np.duration) * 100)
    : 0
  progressTrack.setAttribute('aria-valuenow', String(pctInt))
}

// ─── Progress Bar: Seek ───────────────────────────────────────────────────────
//
// Akış:
//   mousedown → isDragging = true, ilk seek
//   mousemove (document) → sürükleme boyunca seek
//   mouseup   (document) → isDragging = false, transition geri aç
//
// Optimistic UI: seek IPC'si gönderilmeden önce fill anında güncellenir.
// no-transition sadece width'i dondurur; hover height animasyonu devam eder.

function seekFromEvent(clientX: number): void {
  if (currentDuration <= 0) return
  const rect = progressTrack.getBoundingClientRect()
  const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  const seconds = pct * currentDuration

  // Anında görsel güncelleme
  progressFill.classList.add('no-transition')
  progressFill.style.width = `${(pct * 100).toFixed(2)}%`

  window.miniAPI.player.seekTo(seconds)
}

progressTrack.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return   // Sadece sol tıklama
  e.preventDefault()
  e.stopPropagation()
  isDragging = true
  progressTrack.dataset.seeking = 'true'   // CSS [data-seeking] → 5px görsel
  seekFromEvent(e.clientX)
})

// Sürükleme pencere dışına çıkabilir — document üzerinde dinle
document.addEventListener('mousemove', (e) => {
  if (!isDragging) return
  e.preventDefault()
  seekFromEvent(e.clientX)
})

document.addEventListener('mouseup', (e) => {
  if (!isDragging || e.button !== 0) return
  isDragging = false
  delete progressTrack.dataset.seeking   // CSS [data-seeking] kaldır
  // Kısa gecikme: seek yanıtı geldikten sonra transition tekrar açılsın
  requestAnimationFrame(() => {
    progressFill.classList.remove('no-transition')
  })
})

// Klavye ile seek: sol/sağ ok ±5s
progressTrack.addEventListener('keydown', (e) => {
  if (currentDuration <= 0) return
  const currentPct = parseFloat(progressFill.style.width || '0') / 100
  const currentSec = currentPct * currentDuration

  if (e.key === 'ArrowRight') {
    e.preventDefault()
    const target = Math.min(currentDuration, currentSec + 5)
    progressFill.classList.add('no-transition')
    progressFill.style.width = `${((target / currentDuration) * 100).toFixed(2)}%`
    window.miniAPI.player.seekTo(target)
    requestAnimationFrame(() => progressFill.classList.remove('no-transition'))
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    const target = Math.max(0, currentSec - 5)
    progressFill.classList.add('no-transition')
    progressFill.style.width = `${((target / currentDuration) * 100).toFixed(2)}%`
    window.miniAPI.player.seekTo(target)
    requestAnimationFrame(() => progressFill.classList.remove('no-transition'))
  }
})

// ─── Albüm Kapağı: Ana Pencereye Dön ─────────────────────────────────────────
//
// Akış:
//   click → mini-player:close IPC → closeMiniPlayer() → miniWin.destroy()
//   → miniPlayer.ts "closed" event → mainWinRef.show() + mainWinRef.focus()

artWrap.addEventListener('click', (e) => {
  e.stopPropagation()
  window.miniAPI.close()
})

// Klavye erişilebilirliği: Enter / Space da tetikler
artWrap.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    window.miniAPI.close()
  }
})

// ─── Diğer Buton Olayları ─────────────────────────────────────────────────────

btnPrev.addEventListener('click', (e) => {
  e.stopPropagation()
  window.miniAPI.player.previous()
})

btnPlay.addEventListener('click', (e) => {
  e.stopPropagation()
  window.miniAPI.player.togglePlay()
})

btnNext.addEventListener('click', (e) => {
  e.stopPropagation()
  window.miniAPI.player.next()
})

btnClose.addEventListener('click', (e) => {
  e.stopPropagation()
  window.miniAPI.close()
})

// ─── Klavye Kısayolları (genel) ───────────────────────────────────────────────
// progress-track üzerindeyken ArrowLeft/Right seek yapar (yukarıda tanımlı).
// Diğer elementlerdeyken genel kontroller devreye girer.

document.addEventListener('keydown', (e) => {
  // Progress track odaklanmışsa kendi keydown handler'ı yönetir
  if (document.activeElement === progressTrack) return

  switch (e.key) {
    case ' ':
    case 'k':
      e.preventDefault()
      window.miniAPI.player.togglePlay()
      break
    case 'n':
      window.miniAPI.player.next()
      break
    case 'p':
      window.miniAPI.player.previous()
      break
    case 'Escape':
      window.miniAPI.close()
      break
  }
})

// ─── Başlatma ─────────────────────────────────────────────────────────────────

async function init(): Promise<void> {
  // Mevcut çalan şarkıyı hemen göster
  const np = await window.miniAPI.getNowPlaying()
  if (np) {
    console.log(`[MiniPlayer] init — mevcut şarkı: "${np.title}", albumArt: ${np.albumArt ? np.albumArt.substring(0, 50) : 'BOŞ'}`)
    updateUI(np)
  } else {
    console.log('[MiniPlayer] init — şu an çalan şarkı yok, placeholder gösteriliyor')
    showPlaceholder()
  }

  // Değişiklikleri dinle
  window.miniAPI.onNowPlayingChanged((data: NowPlaying) => {
    updateUI(data)
  })
}

init().catch((err) => {
  console.error('[MiniPlayer] Başlatma hatası:', err)
})
