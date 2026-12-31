// ─── Luna Music — Settings Store (Phase 6) ───────────────────────────────────
// Persistent settings storage using better-sqlite3.
// Single file: app.getPath('userData')/luna.db
//
// Two tables:
//   settings   — key/value store for all app settings (JSON-serialized values)
//   eq_presets — named equalizer presets with band gain values

import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import type { LunaSettings, EQBands, EQPreset, EQBands5 } from '../shared/types'
import { DEFAULT_SETTINGS, FLAT_EQ } from '../shared/types'

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Recursively merge `source` into `defaults`, keeping new default keys that source lacks. */
function deepMerge(
  defaults: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...defaults }
  for (const key of Object.keys(source)) {
    const sv = source[key]
    const dv = defaults[key]
    if (dv && sv && typeof dv === 'object' && typeof sv === 'object' &&
        !Array.isArray(dv) && !Array.isArray(sv)) {
      result[key] = deepMerge(dv as Record<string, unknown>, sv as Record<string, unknown>)
    } else {
      result[key] = sv
    }
  }
  return result
}

// ─── State ────────────────────────────────────────────────────────────────────

let db: Database.Database | null = null

// ─── Default EQ Presets ──────────────────────────────────────────────────────

// ─── 10-Band Default EQ Presets (ISO standard frequencies) ──────────────────

const DEFAULT_EQ_PRESETS: Array<{ name: string; bands: EQBands }> = [
  { name: 'Flat',        bands: { hz31: 0, hz63: 0, hz125: 0, hz250: 0, hz500: 0, hz1000: 0, hz2000: 0, hz4000: 0, hz8000: 0, hz16000: 0 } },
  { name: 'Rock',        bands: { hz31: 4, hz63: 3, hz125: 2, hz250: 1, hz500: -1, hz1000: -1, hz2000: 1, hz4000: 3, hz8000: 4, hz16000: 4 } },
  { name: 'Pop',         bands: { hz31: -1, hz63: 0, hz125: 2, hz250: 3, hz500: 4, hz1000: 5, hz2000: 4, hz4000: 3, hz8000: 1, hz16000: -1 } },
  { name: 'Jazz',        bands: { hz31: 3, hz63: 2, hz125: 1, hz250: 1, hz500: -1, hz1000: -1, hz2000: 0, hz4000: 1, hz8000: 2, hz16000: 3 } },
  { name: 'Classical',   bands: { hz31: 3, hz63: 2, hz125: 1, hz250: 1, hz500: 0, hz1000: 0, hz2000: 0, hz4000: 1, hz8000: 2, hz16000: 3 } },
  { name: 'Bass Boost',  bands: { hz31: 8, hz63: 7, hz125: 5, hz250: 3, hz500: 1, hz1000: 0, hz2000: 0, hz4000: 0, hz8000: 0, hz16000: 0 } },
  { name: 'Vocal',       bands: { hz31: -2, hz63: -1, hz125: 0, hz250: 1, hz500: 3, hz1000: 5, hz2000: 4, hz4000: 3, hz8000: 1, hz16000: 0 } },
  { name: 'Electronic',  bands: { hz31: 5, hz63: 4, hz125: 2, hz250: 0, hz500: -1, hz1000: 1, hz2000: 2, hz4000: 3, hz8000: 4, hz16000: 5 } },
  { name: 'R&B',         bands: { hz31: 3, hz63: 5, hz125: 4, hz250: 1, hz500: -1, hz1000: 1, hz2000: 2, hz4000: 3, hz8000: 2, hz16000: 1 } },
  { name: 'Acoustic',    bands: { hz31: 2, hz63: 2, hz125: 1, hz250: 1, hz500: 2, hz1000: 3, hz2000: 2, hz4000: 3, hz8000: 2, hz16000: 1 } },
]

// ─── Legacy 5-band → 10-band Migration ─────────────────────────────────────

/** Map old 5-band EQ values to the nearest 10-band equivalents */
function migrate5to10Bands(old: EQBands5): EQBands {
  return {
    hz31: Math.round(old.hz60 * 0.7),   // sub-bass inherits from 60Hz (reduced)
    hz63: old.hz60,                       // 60 → 63 Hz (closest)
    hz125: Math.round((old.hz60 + old.hz230) / 2),  // interpolate
    hz250: old.hz230,                     // 230 → 250 Hz (closest)
    hz500: Math.round((old.hz230 + old.hz910) / 2),  // interpolate
    hz1000: old.hz910,                    // 910 → 1000 Hz (closest)
    hz2000: Math.round((old.hz910 + old.hz4000) / 2), // interpolate
    hz4000: old.hz4000,                   // 4000 → 4000 Hz (exact)
    hz8000: Math.round((old.hz4000 + old.hz14000) / 2), // interpolate
    hz16000: old.hz14000,                 // 14000 → 16000 Hz (closest)
  }
}

/** Check if an EQ bands object uses the old 5-band format */
function isLegacy5Band(bands: Record<string, unknown>): bands is EQBands5 {
  return 'hz60' in bands && 'hz230' in bands && 'hz910' in bands && !('hz31' in bands)
}

// ─── Init ─────────────────────────────────────────────────────────────────────

export function initStore(): void {
  const dbPath = join(app.getPath('userData'), 'luna.db')
  console.log(`[Store] Opening database: ${dbPath}`)

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')

  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS eq_presets (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL UNIQUE,
      bands      TEXT NOT NULL,
      is_default INTEGER DEFAULT 0
    );
  `)

  // Seed default settings if empty
  const count = db.prepare('SELECT COUNT(*) as c FROM settings').get() as { c: number }
  if (count.c === 0) {
    console.log('[Store] Seeding default settings')
    const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      insert.run(key, JSON.stringify(value))
    }
  }

  // Seed default EQ presets if empty
  const presetCount = db.prepare('SELECT COUNT(*) as c FROM eq_presets').get() as { c: number }
  if (presetCount.c === 0) {
    console.log('[Store] Seeding default EQ presets')
    const insertPreset = db.prepare(
      'INSERT INTO eq_presets (name, bands, is_default) VALUES (?, ?, 1)'
    )
    for (const preset of DEFAULT_EQ_PRESETS) {
      insertPreset.run(preset.name, JSON.stringify(preset.bands))
    }
  }

  // ── Migration: 5-band → 10-band EQ + loudnessNorm boolean → enum ────────
  migrateAudioSettings(db)

  console.log('[Store] Database ready')
}

/** Migrate legacy audio settings to the new format */
function migrateAudioSettings(database: Database.Database): void {
  // 1. Migrate EQ custom bands (5-band → 10-band)
  const playbackRow = database.prepare('SELECT value FROM settings WHERE key = ?').get('playback') as { value: string } | undefined
  if (!playbackRow) return

  try {
    const playback = JSON.parse(playbackRow.value) as Record<string, unknown>
    let changed = false

    // Migrate eqCustomBands
    const bands = playback.eqCustomBands as Record<string, unknown> | undefined
    if (bands && isLegacy5Band(bands)) {
      console.log('[Store] Migrating EQ bands: 5-band → 10-band')
      playback.eqCustomBands = migrate5to10Bands(bands)
      changed = true
    }

    // Migrate loudnessNorm: boolean → 'off' | 'gentle' | 'aggressive'
    const enhancement = playback.soundEnhancement as Record<string, unknown> | undefined
    if (enhancement && typeof enhancement.loudnessNorm === 'boolean') {
      console.log('[Store] Migrating loudnessNorm: boolean → enum')
      enhancement.loudnessNorm = enhancement.loudnessNorm ? 'gentle' : 'off'
      changed = true
    }

    if (changed) {
      database.prepare('UPDATE settings SET value = ? WHERE key = ?').run(
        JSON.stringify(playback), 'playback'
      )
    }
  } catch {
    // Ignore parse errors — defaults will be used via deepMerge
  }

  // 2. Migrate EQ presets (5-band → 10-band)
  const presets = database.prepare('SELECT id, bands, is_default FROM eq_presets').all() as Array<{
    id: number; bands: string; is_default: number
  }>

  for (const preset of presets) {
    try {
      const bands = JSON.parse(preset.bands) as Record<string, unknown>
      if (isLegacy5Band(bands)) {
        if (preset.is_default === 1) {
          // Default presets: replace with new 10-band defaults
          database.prepare('DELETE FROM eq_presets WHERE id = ? AND is_default = 1').run(preset.id)
        } else {
          // User presets: migrate values
          const migrated = migrate5to10Bands(bands)
          database.prepare('UPDATE eq_presets SET bands = ? WHERE id = ?').run(
            JSON.stringify(migrated), preset.id
          )
          console.log(`[Store] Migrated user preset #${preset.id} to 10-band`)
        }
      }
    } catch {
      // skip malformed
    }
  }

  // Re-seed default presets if they were deleted during migration
  const defaultCount = database.prepare(
    'SELECT COUNT(*) as c FROM eq_presets WHERE is_default = 1'
  ).get() as { c: number }

  if (defaultCount.c === 0) {
    console.log('[Store] Re-seeding default EQ presets (10-band)')
    const insertPreset = database.prepare(
      'INSERT INTO eq_presets (name, bands, is_default) VALUES (?, ?, 1)'
    )
    for (const preset of DEFAULT_EQ_PRESETS) {
      insertPreset.run(preset.name, JSON.stringify(preset.bands))
    }
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ensureDb(): Database.Database {
  if (!db) throw new Error('[Store] Database not initialized — call initStore() first')
  return db
}

// ─── Settings CRUD ────────────────────────────────────────────────────────────

export function getAllSettings(): LunaSettings {
  const d = ensureDb()
  const rows = d.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>

  const result = { ...DEFAULT_SETTINGS } as Record<string, unknown>
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value)
      // Deep merge: ensure new default fields are preserved when DB has older data
      const defaultVal = (DEFAULT_SETTINGS as Record<string, unknown>)[row.key]
      if (defaultVal && typeof defaultVal === 'object' && !Array.isArray(defaultVal) &&
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        result[row.key] = deepMerge(defaultVal as Record<string, unknown>, parsed as Record<string, unknown>)
      } else {
        result[row.key] = parsed
      }
    } catch {
      // ignore malformed JSON, use default
    }
  }
  return result as unknown as LunaSettings
}

export function getSetting<K extends keyof LunaSettings>(key: K): LunaSettings[K] {
  const d = ensureDb()
  const row = d.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined

  if (!row) return DEFAULT_SETTINGS[key]
  try {
    const parsed = JSON.parse(row.value)
    const defaultVal = DEFAULT_SETTINGS[key]
    // Deep merge to ensure new default fields are present
    if (defaultVal && typeof defaultVal === 'object' && !Array.isArray(defaultVal) &&
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return deepMerge(
        defaultVal as Record<string, unknown>,
        parsed as Record<string, unknown>,
      ) as LunaSettings[K]
    }
    return parsed as LunaSettings[K]
  } catch {
    return DEFAULT_SETTINGS[key]
  }
}

export function setSetting<K extends keyof LunaSettings>(key: K, value: LunaSettings[K]): void {
  const d = ensureDb()
  d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    key,
    JSON.stringify(value)
  )
}

export function resetSettings(): void {
  const d = ensureDb()
  d.prepare('DELETE FROM settings').run()
  const insert = d.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insert.run(key, JSON.stringify(value))
  }
}

// ─── EQ Presets CRUD ──────────────────────────────────────────────────────────

export function getEQPresets(): EQPreset[] {
  const d = ensureDb()
  const rows = d.prepare('SELECT id, name, bands, is_default FROM eq_presets ORDER BY is_default DESC, name ASC').all() as Array<{
    id: number
    name: string
    bands: string
    is_default: number
  }>

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    bands: JSON.parse(row.bands) as EQBands,
    isDefault: row.is_default === 1,
  }))
}

export function saveEQPreset(name: string, bands: EQBands): number {
  const d = ensureDb()
  const result = d.prepare(
    'INSERT OR REPLACE INTO eq_presets (name, bands, is_default) VALUES (?, ?, 0)'
  ).run(name, JSON.stringify(bands))
  return Number(result.lastInsertRowid)
}

export function deleteEQPreset(id: number): void {
  const d = ensureDb()
  // Don't allow deleting default presets
  d.prepare('DELETE FROM eq_presets WHERE id = ? AND is_default = 0').run(id)
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

export function closeStore(): void {
  if (db) {
    db.close()
    db = null
    console.log('[Store] Database closed')
  }
}
