import { autoUpdater } from 'electron-updater'
import { BrowserWindow, dialog, app } from 'electron'
import logger from './logger'

const TAG = 'Updater'

let mainWindowRef: BrowserWindow | null = null

/**
 * Auto-updater'ı başlat.
 * GitHub Releases'tan güncelleme kontrol eder.
 * Sadece packaged (production) modda çalışır.
 */
export function initAutoUpdater(mainWindow: BrowserWindow): void {
  if (!app.isPackaged) {
    logger.debug(TAG, 'Dev modda — auto-updater atlandı')
    return
  }

  mainWindowRef = mainWindow

  // ── Ayarlar ──────────────────────────────────────────────────────────────
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = {
    info: (...args: unknown[]) => logger.info(TAG, ...args),
    warn: (...args: unknown[]) => logger.warn(TAG, ...args),
    error: (...args: unknown[]) => logger.error(TAG, ...args),
    debug: (...args: unknown[]) => logger.debug(TAG, ...args),
  }

  // ── Event Handlers ───────────────────────────────────────────────────────

  autoUpdater.on('checking-for-update', () => {
    logger.info(TAG, 'Güncelleme kontrol ediliyor...')
  })

  autoUpdater.on('update-available', (info) => {
    logger.info(TAG, `Güncelleme mevcut: v${info.version}`)

    if (!mainWindowRef || mainWindowRef.isDestroyed()) return

    dialog
      .showMessageBox(mainWindowRef, {
        type: 'info',
        title: 'Luna Music — Güncelleme Mevcut',
        message: `Yeni sürüm mevcut: v${info.version}`,
        detail:
          'Güncellemeyi şimdi indirmek ister misiniz?\n\nİndirme tamamlandığında uygulama kapanıp güncellenecektir.',
        buttons: ['İndir', 'Sonra'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((result) => {
        if (result.response === 0) {
          logger.info(TAG, 'Kullanıcı güncellemeyi kabul etti — indirme başlatılıyor')
          autoUpdater.downloadUpdate()
        } else {
          logger.info(TAG, 'Kullanıcı güncellemeyi erteledi')
        }
      })
  })

  autoUpdater.on('update-not-available', () => {
    logger.info(TAG, 'Uygulama güncel')
  })

  autoUpdater.on('download-progress', (progress) => {
    logger.info(
      TAG,
      `İndirme: ${Math.round(progress.percent)}% (${(progress.bytesPerSecond / 1024).toFixed(0)} KB/s)`,
    )

    // Renderer'a progress bildir
    if (mainWindowRef && !mainWindowRef.isDestroyed()) {
      mainWindowRef.webContents.send('updater:progress', {
        percent: progress.percent,
        bytesPerSecond: progress.bytesPerSecond,
        transferred: progress.transferred,
        total: progress.total,
      })
    }
  })

  autoUpdater.on('update-downloaded', () => {
    logger.info(TAG, 'Güncelleme indirildi — kurulum için yeniden başlatılacak')

    if (!mainWindowRef || mainWindowRef.isDestroyed()) {
      autoUpdater.quitAndInstall()
      return
    }

    dialog
      .showMessageBox(mainWindowRef, {
        type: 'info',
        title: 'Luna Music — Güncelleme Hazır',
        message: 'Güncelleme indirildi',
        detail:
          'Uygulamayı şimdi yeniden başlatıp güncellemek ister misiniz?\n\nKaydedilmemiş ayarlarınız korunacaktır.',
        buttons: ['Yeniden Başlat', 'Sonra'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((result) => {
        if (result.response === 0) {
          autoUpdater.quitAndInstall()
        }
      })
  })

  autoUpdater.on('error', (err) => {
    logger.error(TAG, 'Güncelleme hatası:', err)
  })

  // ── İlk Kontrol ─────────────────────────────────────────────────────────
  // Uygulama başladıktan 10 saniye sonra kontrol et
  setTimeout(() => {
    logger.info(TAG, 'İlk güncelleme kontrolü başlatılıyor...')
    autoUpdater.checkForUpdates().catch((err) => {
      logger.error(TAG, 'İlk güncelleme kontrolü başarısız:', err)
    })
  }, 10_000)

  // Her 4 saatte bir kontrol et
  setInterval(
    () => {
      autoUpdater.checkForUpdates().catch((err) => {
        logger.error(TAG, 'Periyodik güncelleme kontrolü başarısız:', err)
      })
    },
    4 * 60 * 60 * 1000,
  )

  logger.info(TAG, 'Auto-updater başlatıldı')
}
