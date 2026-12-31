import { Notification, nativeImage, net } from 'electron'
import type { NativeImage, BrowserWindow } from 'electron'
import type { NowPlaying } from '../shared/types'

// ─── Luna Music — Track Change Notifications ──────────────────────────────────
// Sadece şarkı DEĞİŞTİĞİNDE bildirim gösterir (play/pause değil).
// Albüm kapağı net.fetch ile main process'de indirilir, NativeImage'a çevrilir.
// Bildirime tıklanınca pencere öne getirilir.

// ─── Dedup State ─────────────────────────────────────────────────────────────

/** Son bildirimi gönderilen şarkının title||artist anahtarı */
let lastNotifiedKey = ''

// ─── Albüm Kapağı İndirici ────────────────────────────────────────────────────

/**
 * Verilen URL'den albüm kapağını indirir ve NativeImage döndürür.
 * Hata durumunda null döner — bildirim kapaksız gösterilir.
 * net.fetch: Electron'un kendi HTTP istemcisi (User-Agent + session cookie'lerini taşır).
 */
async function fetchAlbumArt(url: string): Promise<NativeImage | null> {
  if (!url) return null

  try {
    const response = await net.fetch(url, {
      // Hata alırsak sessizce null döndür — image zorunlu değil
      bypassCustomProtocolHandlers: false,
    })

    if (!response.ok) {
      console.warn(`[Luna] Albüm kapağı indirilemedi: HTTP ${response.status} — ${url}`)
      return null
    }

    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    if (buffer.length === 0) return null

    const image = nativeImage.createFromBuffer(buffer)
    return image.isEmpty() ? null : image
  } catch (err) {
    // Ağ hatası, zaman aşımı, geçersiz URL vb. — sessizce geç
    console.warn('[Luna] Albüm kapağı fetch hatası:', err instanceof Error ? err.message : err)
    return null
  }
}

// ─── Bildirim Gösterici ───────────────────────────────────────────────────────

/**
 * Şarkı değişiminde Windows bildirimi gösterir.
 *
 * Kurallar:
 *  - title + artist aynıysa tekrar gösterme (dedup)
 *  - Sadece şarkı değişiminde çağrılmalı — play/pause/volume değil
 *  - Albüm kapağını async indirir; başarısız olsa bile bildirim gönderilir
 *  - silent: true — sistem sesi çalmasın (müzik zaten çalıyor)
 *  - Tıklanınca pencereyi öne getir
 *
 * @param np  Yeni çalan şarkının NowPlaying snapshot'ı
 * @param win Tıklandığında öne getirilecek BrowserWindow referansı
 */
export async function showTrackNotification(
  np: NowPlaying,
  win: BrowserWindow | null,
): Promise<void> {
  // Başlık veya sanatçı yoksa (YTM henüz yüklemedi) gösterme
  if (!np.title && !np.artist) return

  // Dedup: aynı şarkı tekrar bildirim gönderme
  const key = `${np.title}||${np.artist}`
  if (key === lastNotifiedKey) return
  lastNotifiedKey = key

  console.log(`[Luna] Bildirim hazırlanıyor: "${np.title}" — "${np.artist}"`)

  // Albüm kapağını indir (async — başarısız olsa bildirim yine gönderilir)
  let icon: NativeImage | undefined
  if (np.albumArt) {
    const img = await fetchAlbumArt(np.albumArt)
    if (img && !img.isEmpty()) {
      icon = img
    }
  }

  // Bildirim gövdesi: Sanatçı — Albüm
  const bodyParts: string[] = []
  if (np.artist) bodyParts.push(np.artist)
  if (np.album) bodyParts.push(np.album)
  const body = bodyParts.join(' — ')

  let notification: InstanceType<typeof Notification>

  try {
    notification = new Notification({
      title: np.title || 'Luna Music',
      body,
      icon,
      silent: true, // Müzik zaten çalıyor — bildirim sesi istemiyoruz
    })
  } catch (err) {
    console.error('[Luna] Notification oluşturulamadı:', err)
    return
  }

  // Bildirime tıklanınca pencereyi öne getir
  notification.on('click', () => {
    if (win && !win.isDestroyed()) {
      win.show()
      win.focus()
    }
  })

  notification.show()
  console.log(`[Luna] Bildirim gönderildi: "${np.title}"`)
}

/**
 * Dedup state'i sıfırla.
 * Uygulama yeniden başlatılmadan aynı şarkı için bildirim göstermek gerektiğinde kullanılır.
 */
export function resetNotificationState(): void {
  lastNotifiedKey = ''
}
