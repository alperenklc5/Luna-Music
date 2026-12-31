import { session } from 'electron'
import { execSync } from 'child_process'
import { createDecipheriv } from 'crypto'
import { readFileSync, copyFileSync, unlinkSync, existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'

// ─── Chrome Cookie Import ─────────────────────────────────────────────────────
// Windows-specific: reads Chrome's SQLite cookie store, decrypts v10/v11
// values with AES-256-GCM (key is DPAPI-wrapped in Local State), then
// writes all .youtube.com + .google.com cookies into Electron's persist:ytmusic
// session so ytmView is immediately authenticated.

const YTM_PARTITION = 'persist:ytmusic'

// ─── Chrome File Paths ────────────────────────────────────────────────────────

function chromePaths(): { cookies: string; localState: string } {
  const base = process.env['LOCALAPPDATA'] ?? ''
  const profile = join(base, 'Google', 'Chrome', 'User Data', 'Default')
  return {
    // Chrome 96+ stores cookies under Network/Cookies
    cookies: join(profile, 'Network', 'Cookies'),
    localState: join(base, 'Google', 'Chrome', 'User Data', 'Local State'),
  }
}

// ─── DPAPI Decryption via PowerShell ─────────────────────────────────────────
// We write input/output to temp files to avoid any shell escaping problems
// with base64 strings. PowerShell runs as the current user so DPAPI works.

function decryptWithDPAPI(encrypted: Buffer): Buffer {
  const id = `${process.pid}-${Date.now()}`
  const tmpIn     = join(tmpdir(), `luna-dp-in-${id}.b64`)
  const tmpOut    = join(tmpdir(), `luna-dp-out-${id}.b64`)
  const tmpScript = join(tmpdir(), `luna-dp-${id}.ps1`)

  writeFileSync(tmpIn, encrypted.toString('base64'), 'utf-8')

  const script = `
Add-Type -AssemblyName System.Security
$enc = [System.Convert]::FromBase64String([System.IO.File]::ReadAllText('${tmpIn.replace(/\\/g, '\\\\')}'))
$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[System.IO.File]::WriteAllText('${tmpOut.replace(/\\/g, '\\\\')}', [System.Convert]::ToBase64String($dec))
`.trim()

  writeFileSync(tmpScript, script, 'utf-8')

  try {
    execSync(
      `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${tmpScript}"`,
      { timeout: 15_000, stdio: 'ignore' },
    )
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('ENOENT') || msg.includes('not recognized') || msg.includes('not found')) {
      throw new Error('PowerShell is required for Chrome cookie import but was not found on this system.')
    }
    throw new Error(`PowerShell DPAPI decryption failed: ${msg}`)
  }
  try {
    const result = readFileSync(tmpOut, 'utf-8').trim()
    return Buffer.from(result, 'base64')
  } finally {
    for (const f of [tmpIn, tmpOut, tmpScript]) {
      try { unlinkSync(f) } catch { /* ignore */ }
    }
  }
}

// ─── Chrome AES Key ───────────────────────────────────────────────────────────
// Local State → os_crypt.encrypted_key = base64("DPAPI" + DPAPI(aes_key))
// Strip 5-byte "DPAPI" prefix, DPAPI-decrypt the rest → 32-byte AES-256 key.

function getChromeAESKey(localStatePath: string): Buffer {
  const localState = JSON.parse(readFileSync(localStatePath, 'utf-8')) as {
    os_crypt: { encrypted_key: string }
  }
  const withPrefix = Buffer.from(localState.os_crypt.encrypted_key, 'base64')
  const encrypted  = withPrefix.slice(5) // strip 'DPAPI' (5 ASCII bytes)
  return decryptWithDPAPI(encrypted)
}

// ─── Cookie Value Decryption ──────────────────────────────────────────────────
// v10/v11 format: 3-byte sig + 12-byte nonce + ciphertext + 16-byte GCM tag

function decryptCookieValue(encryptedValue: Buffer, aesKey: Buffer): string | null {
  if (!encryptedValue || encryptedValue.length < 19) return null

  const sig = encryptedValue.slice(0, 3).toString('ascii')

  if (sig !== 'v10' && sig !== 'v11') {
    // Unencrypted (pre-Chrome-80) — value stored as plain UTF-8
    const plain = encryptedValue.toString('utf-8')
    return plain || null
  }

  try {
    const nonce      = encryptedValue.slice(3, 15)
    const ciphertext = encryptedValue.slice(15, -16)
    const authTag    = encryptedValue.slice(-16)

    const decipher = createDecipheriv('aes-256-gcm', aesKey, nonce)
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf-8')
  } catch {
    return null // wrong key or corrupted entry — skip
  }
}

// ─── Public Interface ─────────────────────────────────────────────────────────

export interface CookieImportResult {
  success: boolean
  imported: number
  skipped: number
  message: string
}

export async function importChromeCookies(): Promise<CookieImportResult> {
  const result: CookieImportResult = { success: false, imported: 0, skipped: 0, message: '' }

  if (process.platform !== 'win32') {
    result.message = 'Chrome cookie import is only available on Windows. Please use "Sign in" instead.'
    return result
  }

  const paths = chromePaths()

  if (!existsSync(paths.cookies)) {
    result.message = 'Chrome cookie file not found. Is Google Chrome installed?'
    return result
  }
  if (!existsSync(paths.localState)) {
    result.message = 'Chrome Local State not found.'
    return result
  }

  const id    = `${process.pid}-${Date.now()}`
  const tmpDb = join(tmpdir(), `luna-cookies-${id}.db`)

  try {
    // ── Copy DB to temp (Chrome may hold a lock on the original) ─────────
    copyFileSync(paths.cookies, tmpDb)

    // Copy WAL/SHM sidecar files if present (SQLite WAL mode)
    for (const ext of ['-wal', '-shm']) {
      const src = paths.cookies + ext
      if (existsSync(src)) {
        try { copyFileSync(src, tmpDb + ext) } catch { /* non-fatal */ }
      }
    }

    // ── Get Chrome's AES encryption key ──────────────────────────────────
    const aesKey = getChromeAESKey(paths.localState)

    // ── Query cookies from SQLite ─────────────────────────────────────────
    const db = new Database(tmpDb, { readonly: true, fileMustExist: true })

    const rows = db.prepare(`
      SELECT host_key, name, value, encrypted_value,
             path, expires_utc, is_secure, is_httponly, samesite
      FROM   cookies
      WHERE  host_key LIKE '%.youtube.com'
          OR host_key LIKE '%.google.com'
          OR host_key  =   'youtube.com'
          OR host_key  =   'google.com'
    `).all() as Array<{
      host_key:        string
      name:            string
      value:           string
      encrypted_value: Buffer
      path:            string
      expires_utc:     number
      is_secure:       number
      is_httponly:     number
      samesite:        number
    }>

    db.close()

    console.log(`[Luna] Cookie import: ${rows.length} satır sorgulandı`)

    // ── Write cookies into Electron session ───────────────────────────────
    const ytmSession = session.fromPartition(YTM_PARTITION)

    for (const row of rows) {
      // Prefer plaintext value; fall back to decrypted encrypted_value
      let value = row.value || ''

      if (!value && row.encrypted_value?.length > 0) {
        const decrypted = decryptCookieValue(row.encrypted_value, aesKey)
        if (decrypted === null) { result.skipped++; continue }
        value = decrypted
      }

      if (!value) { result.skipped++; continue }

      // Chrome expiry: microseconds since Windows epoch (1601-01-01)
      // Electron expiry: seconds since Unix epoch (1970-01-01)
      // Delta: 11,644,473,600 seconds
      let expirationDate: number | undefined
      if (row.expires_utc > 0) {
        const unix = row.expires_utc / 1_000_000 - 11_644_473_600
        if (unix > Date.now() / 1_000) expirationDate = unix
      }

      try {
        const domain  = row.host_key
        const urlHost = domain.startsWith('.') ? domain.slice(1) : domain

        await ytmSession.cookies.set({
          url:      `https://${urlHost}`,
          name:     row.name,
          value,
          domain,
          path:     row.path || '/',
          secure:   row.is_secure   === 1,
          httpOnly: row.is_httponly === 1,
          ...(expirationDate !== undefined ? { expirationDate } : {}),
        })
        result.imported++
      } catch {
        result.skipped++
      }
    }

    // Flush to disk before reloading ytmView
    await ytmSession.cookies.flushStore()

    result.success = true
    result.message = `${result.imported} cookies imported from Chrome.`
    console.log(
      `[Luna] Cookie import tamamlandı — ${result.imported} aktarıldı, ${result.skipped} atlandı`,
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    result.message = `Import failed: ${msg}`
    console.error('[Luna] Cookie import hatası:', err)
  } finally {
    // Clean up all temp files
    for (const ext of ['', '-wal', '-shm']) {
      try { if (existsSync(tmpDb + ext)) unlinkSync(tmpDb + ext) } catch { /* ignore */ }
    }
  }

  return result
}
