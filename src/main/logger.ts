import { app, dialog } from 'electron'
import { join } from 'path'
import { mkdirSync, appendFileSync, existsSync, readdirSync, unlinkSync, statSync } from 'fs'

// ─── Log Dizini ──────────────────────────────────────────────────────────────

const LOG_DIR = join(app.getPath('userData'), 'logs')
const MAX_LOG_FILES = 5 // Eski log dosyalarını temizle
const MAX_LOG_SIZE_MB = 10 // Tek dosya max boyutu

// ─── Log Seviyeleri ──────────────────────────────────────────────────────────

type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal'

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  fatal: 4,
}

// Production'da debug logları yazmayız
const MIN_LEVEL: LogLevel = app.isPackaged ? 'info' : 'debug'

// ─── State ───────────────────────────────────────────────────────────────────

let logFilePath: string = ''
let isInitialized = false

// ─── Başlatma ────────────────────────────────────────────────────────────────

function initLogger(): void {
  if (isInitialized) return

  try {
    mkdirSync(LOG_DIR, { recursive: true })

    // Dosya adı: luna-YYYY-MM-DD.log
    const now = new Date()
    const dateStr = now.toISOString().split('T')[0]
    logFilePath = join(LOG_DIR, `luna-${dateStr}.log`)

    // Eski log dosyalarını temizle
    cleanOldLogs()

    isInitialized = true

    // Başlangıç bilgisi yaz
    const separator = '═'.repeat(70)
    writeToFile(`\n${separator}`)
    writeToFile(`Luna Music v${app.getVersion()} — ${now.toISOString()}`)
    writeToFile(`Platform: ${process.platform} ${process.arch}`)
    writeToFile(`Electron: ${process.versions.electron}`)
    writeToFile(`Chrome: ${process.versions.chrome}`)
    writeToFile(`Node: ${process.versions.node}`)
    writeToFile(`Packaged: ${app.isPackaged}`)
    writeToFile(`User Data: ${app.getPath('userData')}`)
    writeToFile(separator)
  } catch (err) {
    console.error('[Logger] Log dizini oluşturulamadı:', err)
  }
}

// ─── Dosyaya Yaz ─────────────────────────────────────────────────────────────

function writeToFile(message: string): void {
  if (!logFilePath) return
  try {
    // Dosya boyutu kontrolü
    if (existsSync(logFilePath)) {
      const stats = statSync(logFilePath)
      if (stats.size > MAX_LOG_SIZE_MB * 1024 * 1024) {
        // Dosya çok büyük, yeni dosya oluştur
        const now = new Date()
        const timestamp = now.toISOString().replace(/[:.]/g, '-')
        logFilePath = join(LOG_DIR, `luna-${timestamp}.log`)
      }
    }
    appendFileSync(logFilePath, message + '\n', 'utf-8')
  } catch {
    // Log yazamazsak sessizce devam et
  }
}

// ─── Eski Log Temizliği ──────────────────────────────────────────────────────

function cleanOldLogs(): void {
  try {
    const files = readdirSync(LOG_DIR)
      .filter((f) => f.startsWith('luna-') && f.endsWith('.log'))
      .map((f) => ({
        name: f,
        path: join(LOG_DIR, f),
        mtime: statSync(join(LOG_DIR, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime)

    // En yeni MAX_LOG_FILES dosya dışındakileri sil
    for (let i = MAX_LOG_FILES; i < files.length; i++) {
      try {
        unlinkSync(files[i].path)
      } catch {
        // Silemediyse geç
      }
    }
  } catch {
    // Temizlik başarısız olduysa devam et
  }
}

// ─── Format ──────────────────────────────────────────────────────────────────

function formatMessage(level: LogLevel, tag: string, ...args: unknown[]): string {
  const now = new Date().toISOString()
  const levelStr = level.toUpperCase().padEnd(5)
  const msg = args
    .map((a) => {
      if (a instanceof Error) return `${a.message}\n${a.stack}`
      if (typeof a === 'object') {
        try {
          return JSON.stringify(a, null, 2)
        } catch {
          return String(a)
        }
      }
      return String(a)
    })
    .join(' ')

  return `[${now}] [${levelStr}] [${tag}] ${msg}`
}

// ─── Public API ──────────────────────────────────────────────────────────────

function log(level: LogLevel, tag: string, ...args: unknown[]): void {
  if (!isInitialized) initLogger()
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[MIN_LEVEL]) return

  const formatted = formatMessage(level, tag, ...args)

  // Konsola yaz (dev modunda)
  if (!app.isPackaged) {
    switch (level) {
      case 'error':
      case 'fatal':
        console.error(formatted)
        break
      case 'warn':
        console.warn(formatted)
        break
      default:
        console.log(formatted)
    }
  }

  // Dosyaya yaz
  writeToFile(formatted)
}

export const logger = {
  debug: (tag: string, ...args: unknown[]) => log('debug', tag, ...args),
  info: (tag: string, ...args: unknown[]) => log('info', tag, ...args),
  warn: (tag: string, ...args: unknown[]) => log('warn', tag, ...args),
  error: (tag: string, ...args: unknown[]) => log('error', tag, ...args),
  fatal: (tag: string, ...args: unknown[]) => log('fatal', tag, ...args),

  /** Log dosyasının yolunu döndürür */
  getLogPath: () => logFilePath,

  /** Log dizininin yolunu döndürür */
  getLogDir: () => LOG_DIR,
}

// ─── Global Error Handlers ───────────────────────────────────────────────────

export function installGlobalErrorHandlers(): void {
  initLogger()

  process.on('uncaughtException', (error: Error) => {
    logger.fatal('Process', 'Uncaught Exception:', error)

    // Production'da kullanıcıya hata dialog'u göster
    if (app.isPackaged) {
      try {
        dialog.showErrorBox(
          'Luna Music — Beklenmeyen Hata',
          `Bir hata oluştu ve uygulama kapanması gerekebilir.\n\n` +
            `Hata: ${error.message}\n\n` +
            `Log dosyası: ${logFilePath}\n\n` +
            `Bu sorunu bildirmek için log dosyasını paylaşabilirsiniz.`,
        )
      } catch {
        // Dialog gösterilemezse sessizce devam et
      }
    }
  })

  process.on('unhandledRejection', (reason: unknown) => {
    const error = reason instanceof Error ? reason : new Error(String(reason))
    logger.error('Process', 'Unhandled Promise Rejection:', error)
  })

  logger.info('Logger', 'Global error handlers installed')
}

export default logger
