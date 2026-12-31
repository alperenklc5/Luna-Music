import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  X,
  Settings as SettingsIcon,
  Palette,
  Volume2,
  Keyboard,
  Info,
  Save,
  RotateCcw,
  Headphones,
  Timer,
  Gauge,
  AudioWaveform,
} from 'lucide-react'
import type { LunaSettings, EQBands, EQPreset, LoudnessNormMode, AudioQualityInfo } from '@shared/types'
import { DEFAULT_SETTINGS, FLAT_EQ } from '@shared/types'
import './Settings.css'

// ── Tab Type ─────────────────────────────────────────────────────────────────

type SettingsTab = 'general' | 'appearance' | 'playback' | 'shortcuts' | 'about'

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
  { id: 'general', label: 'General', icon: <SettingsIcon size={16} /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette size={16} /> },
  { id: 'playback', label: 'Playback & EQ', icon: <Volume2 size={16} /> },
  { id: 'shortcuts', label: 'Shortcuts', icon: <Keyboard size={16} /> },
  { id: 'about', label: 'About', icon: <Info size={16} /> },
]

const BAND_KEYS: Array<keyof EQBands> = [
  'hz31', 'hz63', 'hz125', 'hz250', 'hz500',
  'hz1000', 'hz2000', 'hz4000', 'hz8000', 'hz16000',
]
const BAND_LABELS = ['31', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']

// ── Props ────────────────────────────────────────────────────────────────────

interface SettingsProps {
  isOpen: boolean
  onClose: () => void
}

// ── Toggle Switch ────────────────────────────────────────────────────────────

const ToggleSwitch: React.FC<{ on: boolean; onChange: (v: boolean) => void }> = ({ on, onChange }) => (
  <button
    className={`toggle-switch${on ? ' toggle-switch--on' : ''}`}
    onClick={() => onChange(!on)}
    role="switch"
    aria-checked={on}
  >
    <div className="toggle-switch__knob" />
  </button>
)

// ── Shortcut Recorder ────────────────────────────────────────────────────────

const ShortcutRecorder: React.FC<{
  value: string
  onChange: (v: string) => void
}> = ({ value, onChange }) => {
  const [recording, setRecording] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!recording) return

    const handler = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()

      if (e.key === 'Escape') {
        setRecording(false)
        return
      }

      const parts: string[] = []
      if (e.ctrlKey) parts.push('Ctrl')
      if (e.altKey) parts.push('Alt')
      if (e.shiftKey) parts.push('Shift')
      if (e.metaKey) parts.push('Super')

      const key = e.key
      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
        parts.push(key.length === 1 ? key.toUpperCase() : key)
        onChange(parts.join('+'))
        setRecording(false)
      }
    }

    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [recording, onChange])

  return (
    <button
      ref={ref}
      className={`shortcut-recorder${recording ? ' shortcut-recorder--recording' : ''}`}
      onClick={() => setRecording(true)}
    >
      {recording ? (
        <span className="shortcut-recorder__placeholder">Press keys...</span>
      ) : (
        value || <span className="shortcut-recorder__placeholder">Not set</span>
      )}
    </button>
  )
}

// ── Audio Quality Badge ─────────────────────────────────────────────────────

const AudioQualityBadge: React.FC = () => {
  const [quality, setQuality] = useState<AudioQualityInfo | null>(null)

  useEffect(() => {
    window.lunaAPI.audio.getQuality().then(setQuality).catch(() => {})
    const unsub = window.lunaAPI.audio.onQualityChanged(setQuality)
    return unsub
  }, [])

  if (!quality) {
    return (
      <div className="audio-quality-badge audio-quality-badge--loading">
        <span className="audio-quality-badge__text">Detecting audio quality...</span>
      </div>
    )
  }

  const qualityDots = quality.quality === 'lossless' ? 4 :
                      quality.quality === 'high' ? 3 :
                      quality.quality === 'normal' ? 2 : 1

  return (
    <div className="audio-quality-badge">
      <div className="audio-quality-badge__row">
        <span className="audio-quality-badge__label">Codec</span>
        <span className="audio-quality-badge__value">{quality.codec.toUpperCase()}</span>
      </div>
      {quality.bitrate > 0 && (
        <div className="audio-quality-badge__row">
          <span className="audio-quality-badge__label">Bitrate</span>
          <span className="audio-quality-badge__value">{quality.bitrate} kbps</span>
        </div>
      )}
      <div className="audio-quality-badge__row">
        <span className="audio-quality-badge__label">Sample Rate</span>
        <span className="audio-quality-badge__value">{(quality.sampleRate / 1000).toFixed(1)} kHz</span>
      </div>
      <div className="audio-quality-badge__row">
        <span className="audio-quality-badge__label">Channels</span>
        <span className="audio-quality-badge__value">{quality.channelCount === 2 ? 'Stereo' : quality.channelCount === 1 ? 'Mono' : `${quality.channelCount}ch`}</span>
      </div>
      <div className="audio-quality-badge__row">
        <span className="audio-quality-badge__label">Quality</span>
        <span className="audio-quality-badge__dots">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className={`audio-quality-dot${i < qualityDots ? ' audio-quality-dot--filled' : ''}`} />
          ))}
          <span className="audio-quality-badge__quality-label">
            {quality.quality.charAt(0).toUpperCase() + quality.quality.slice(1)}
          </span>
        </span>
      </div>
    </div>
  )
}

// ── Main Settings Component ──────────────────────────────────────────────────

const Settings: React.FC<SettingsProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general')
  const [settings, setSettings] = useState<LunaSettings>(DEFAULT_SETTINGS)
  const [presets, setPresets] = useState<EQPreset[]>([])
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)

  // ── Load settings + presets on open ──────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return
    const load = async (): Promise<void> => {
      try {
        const [allSettings, eqPresets] = await Promise.all([
          window.lunaAPI.settings.getAll(),
          window.lunaAPI.eq.getPresets(),
        ])
        setSettings(allSettings)
        setPresets(eqPresets)
        setSelectedPresetId(allSettings.playback.eqPresetId)
      } catch (e) {
        console.error('[Settings] Failed to load settings, using defaults:', e)
      }
      setLoaded(true)
    }
    load()
  }, [isOpen])

  // ── Close on Escape ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [isOpen, onClose])

  // ── Persist a setting key ────────────────────────────────────────────────
  const updateSetting = useCallback(
    <K extends keyof LunaSettings>(key: K, value: LunaSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }))
      window.lunaAPI.settings.set(key, value)
    },
    [],
  )

  // ── EQ Band change ──────────────────────────────────────────────────────
  const handleBandChange = useCallback(
    (band: keyof EQBands, value: number) => {
      const newBands = { ...settings.playback.eqCustomBands, [band]: value }
      const newPlayback = { ...settings.playback, eqCustomBands: newBands, eqPresetId: null }
      updateSetting('playback', newPlayback)
      setSelectedPresetId(null)
      window.lunaAPI.eq.setBands(newBands)
    },
    [settings.playback, updateSetting],
  )

  // ── EQ Preset select ────────────────────────────────────────────────────
  const handlePresetSelect = useCallback(
    (presetId: number) => {
      const preset = presets.find((p) => p.id === presetId)
      if (!preset) return
      setSelectedPresetId(presetId)
      const newPlayback = {
        ...settings.playback,
        eqCustomBands: { ...preset.bands },
        eqPresetId: presetId,
      }
      updateSetting('playback', newPlayback)
      window.lunaAPI.eq.setBands(preset.bands)
    },
    [presets, settings.playback, updateSetting],
  )

  // ── EQ Enabled toggle ───────────────────────────────────────────────────
  const handleEqToggle = useCallback(
    (enabled: boolean) => {
      const newPlayback = { ...settings.playback, eqEnabled: enabled }
      updateSetting('playback', newPlayback)
      window.lunaAPI.eq.setEnabled(enabled)
    },
    [settings.playback, updateSetting],
  )

  // ── Reset EQ to flat ────────────────────────────────────────────────────
  const handleEqReset = useCallback(() => {
    const flatPreset = presets.find((p) => p.name === 'Flat')
    if (flatPreset) {
      handlePresetSelect(flatPreset.id)
    } else {
      const newPlayback = {
        ...settings.playback,
        eqCustomBands: { ...FLAT_EQ },
        eqPresetId: null,
      }
      updateSetting('playback', newPlayback)
      setSelectedPresetId(null)
      window.lunaAPI.eq.setBands(FLAT_EQ)
    }
  }, [presets, settings.playback, updateSetting, handlePresetSelect])

  // ── Save Custom Preset ──────────────────────────────────────────────────
  const handleSavePreset = useCallback(async () => {
    const name = prompt('Preset name:')
    if (!name || !name.trim()) return
    const newId = await window.lunaAPI.eq.savePreset(name.trim(), settings.playback.eqCustomBands)
    const refreshed = await window.lunaAPI.eq.getPresets()
    setPresets(refreshed)
    setSelectedPresetId(newId)
    const newPlayback = { ...settings.playback, eqPresetId: newId }
    updateSetting('playback', newPlayback)
  }, [settings.playback, updateSetting])

  // ── Bass Boost toggle ───────────────────────────────────────────────────
  const handleBassBoostToggle = useCallback(
    (enabled: boolean) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, bassBoost: enabled }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setBassBoost(enabled, newEnhancement.bassBoostGain)
    },
    [settings.playback, updateSetting],
  )

  // ── Bass Boost gain ─────────────────────────────────────────────────────
  const handleBassBoostGain = useCallback(
    (gain: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, bassBoostGain: gain }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setBassBoost(newEnhancement.bassBoost, gain)
    },
    [settings.playback, updateSetting],
  )

  // ── Preamp gain ─────────────────────────────────────────────────────────
  const handlePreampChange = useCallback(
    (gain: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, preampGain: gain }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setPreamp(gain)
    },
    [settings.playback, updateSetting],
  )

  // ── Loudness normalization mode ───────────────────────────────────────
  const handleLoudnessChange = useCallback(
    (mode: LoudnessNormMode) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, loudnessNorm: mode }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setLoudnessNorm(mode)
    },
    [settings.playback, updateSetting],
  )

  // ── Stereo widening toggle + amount ─────────────────────────────────────
  const handleStereoWideningToggle = useCallback(
    (enabled: boolean) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, stereoWidening: enabled }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setStereoWidening(enabled, settings.playback.soundEnhancement.stereoWideningAmount)
    },
    [settings.playback, updateSetting],
  )

  const handleStereoWideningAmount = useCallback(
    (amount: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, stereoWideningAmount: amount }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setStereoWidening(settings.playback.soundEnhancement.stereoWidening, amount)
    },
    [settings.playback, updateSetting],
  )

  // ── Crossfeed toggle + amount ──────────────────────────────────────────
  const handleCrossfeedToggle = useCallback(
    (enabled: boolean) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, crossfeedEnabled: enabled }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setCrossfeed(enabled, settings.playback.soundEnhancement.crossfeedAmount)
    },
    [settings.playback, updateSetting],
  )

  const handleCrossfeedAmount = useCallback(
    (amount: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, crossfeedAmount: amount }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setCrossfeed(settings.playback.soundEnhancement.crossfeedEnabled, amount)
    },
    [settings.playback, updateSetting],
  )

  // ── Haas effect toggle + delay ─────────────────────────────────────────
  const handleHaasToggle = useCallback(
    (enabled: boolean) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, haasEffectEnabled: enabled }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setHaasEffect(enabled, settings.playback.soundEnhancement.haasDelayMs)
    },
    [settings.playback, updateSetting],
  )

  const handleHaasDelay = useCallback(
    (delayMs: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, haasDelayMs: delayMs }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setHaasEffect(settings.playback.soundEnhancement.haasEffectEnabled, delayMs)
    },
    [settings.playback, updateSetting],
  )

  // ── Crossfade toggle + duration ────────────────────────────────────────
  const handleCrossfadeToggle = useCallback(
    (enabled: boolean) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, crossfadeEnabled: enabled }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setCrossfade(enabled, settings.playback.soundEnhancement.crossfadeDuration)
    },
    [settings.playback, updateSetting],
  )

  const handleCrossfadeDuration = useCallback(
    (duration: number) => {
      const newEnhancement = { ...settings.playback.soundEnhancement, crossfadeDuration: duration }
      const newPlayback = { ...settings.playback, soundEnhancement: newEnhancement }
      updateSetting('playback', newPlayback)
      window.lunaAPI.audio.setCrossfade(settings.playback.soundEnhancement.crossfadeEnabled, duration)
    },
    [settings.playback, updateSetting],
  )

  // ── Shortcut change ─────────────────────────────────────────────────────
  const handleShortcutChange = useCallback(
    (action: string, keys: string) => {
      const newShortcuts = { ...settings.shortcuts, [action]: keys }
      updateSetting('shortcuts', newShortcuts)
    },
    [settings.shortcuts, updateSetting],
  )

  // ── Overlay click → close ───────────────────────────────────────────────
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose()
    },
    [onClose],
  )

  if (!loaded && isOpen) {
    return (
      <div className={`settings-overlay${isOpen ? ' settings-overlay--open' : ''}`} onClick={handleOverlayClick}>
        <div className="settings-modal" />
      </div>
    )
  }

  // ── Tab Content Renderers ──────────────────────────────────────────────

  const renderGeneral = (): React.ReactNode => (
    <>
      <div className="settings-section">
        <div className="settings-section__title">Startup</div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Start with Windows</span>
            <span className="settings-row__label-desc">Launch Luna when you log in</span>
          </div>
          <ToggleSwitch
            on={settings.general.startWithWindows}
            onChange={(v) => updateSetting('general', { ...settings.general, startWithWindows: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Start minimized</span>
            <span className="settings-row__label-desc">Start in system tray</span>
          </div>
          <ToggleSwitch
            on={settings.general.startMinimized}
            onChange={(v) => updateSetting('general', { ...settings.general, startMinimized: v })}
          />
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Close to tray</span>
            <span className="settings-row__label-desc">Keep playing when window is closed</span>
          </div>
          <ToggleSwitch
            on={settings.general.closeToTray}
            onChange={(v) => updateSetting('general', { ...settings.general, closeToTray: v })}
          />
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section__title">Language</div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Display language</span>
          </div>
          <select
            className="settings-select"
            value={settings.general.language}
            onChange={(e) => updateSetting('general', { ...settings.general, language: e.target.value as 'en' | 'tr' })}
          >
            <option value="en">English</option>
            <option value="tr">Turkish</option>
          </select>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section__title">Notifications</div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Track notifications</span>
            <span className="settings-row__label-desc">Show notification on track change</span>
          </div>
          <ToggleSwitch
            on={settings.playback.notifications}
            onChange={(v) => updateSetting('playback', { ...settings.playback, notifications: v })}
          />
        </div>
      </div>
    </>
  )

  const renderAppearance = (): React.ReactNode => (
    <>
      <div className="settings-section">
        <div className="settings-section__title">Colors</div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Accent color</span>
            <span className="settings-row__label-desc">Primary UI color</span>
          </div>
          <div className="settings-color-picker">
            <div className="settings-color-swatch" style={{ backgroundColor: settings.appearance.accentColor }}>
              <input
                type="color"
                value={settings.appearance.accentColor}
                onChange={(e) =>
                  updateSetting('appearance', { ...settings.appearance, accentColor: e.target.value })
                }
              />
            </div>
            <span className="settings-color-hex">{settings.appearance.accentColor}</span>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span className="settings-row__label-text">Dynamic colors</span>
            <span className="settings-row__label-desc">Tint UI based on album art</span>
          </div>
          <ToggleSwitch
            on={settings.appearance.dynamicColors}
            onChange={(v) =>
              updateSetting('appearance', { ...settings.appearance, dynamicColors: v })
            }
          />
        </div>
      </div>
    </>
  )

  const renderPlayback = (): React.ReactNode => {
    const se = settings.playback.soundEnhancement
    return (
      <>
        {/* ── Audio Quality ─────────────────────────────────────────────────── */}
        <div className="settings-section">
          <div className="settings-section__title">
            <AudioWaveform size={14} style={{ marginRight: 6, opacity: 0.6 }} />
            Audio Quality
          </div>
          <AudioQualityBadge />
        </div>

        {/* ── Equalizer ──────────────────────────────────────────────────────── */}
        <div className="settings-section">
          <div className="settings-section__title">Equalizer</div>
          <div className="eq-container">
            <div className="eq-header">
              <div className="eq-header__left">
                <span className="eq-header__title">EQ</span>
                <ToggleSwitch on={settings.playback.eqEnabled} onChange={handleEqToggle} />
              </div>
              <select
                className="eq-preset-select"
                value={selectedPresetId ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value)
                  if (id) handlePresetSelect(id)
                }}
              >
                <option value="" disabled>
                  Select preset
                </option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Preamp slider */}
            <div className="eq-preamp">
              <span className="eq-preamp__label">Preamp</span>
              <input
                type="range"
                className="eq-preamp__slider"
                min={-12}
                max={6}
                step={0.5}
                value={se.preampGain}
                onChange={(e) => handlePreampChange(Number(e.target.value))}
                disabled={!settings.playback.eqEnabled}
              />
              <span className="eq-preamp__value">
                {se.preampGain > 0 ? `+${se.preampGain}` : se.preampGain} dB
              </span>
            </div>

            <div className="eq-sliders eq-sliders--10band">
              {BAND_KEYS.map((key, i) => {
                const val = settings.playback.eqCustomBands[key]
                return (
                  <div className="eq-band" key={key}>
                    <span className="eq-band__value">
                      {val > 0 ? `+${val}` : val}
                    </span>
                    <div className="eq-band__slider-wrap">
                      <input
                        type="range"
                        className="eq-band__slider"
                        min={-12}
                        max={12}
                        step={1}
                        value={val}
                        onChange={(e) => handleBandChange(key, Number(e.target.value))}
                        disabled={!settings.playback.eqEnabled}
                      />
                    </div>
                    <span className="eq-band__freq">{BAND_LABELS[i]}</span>
                  </div>
                )
              })}
            </div>

            <div className="eq-actions">
              <button className="eq-save-btn" onClick={handleSavePreset}>
                <Save size={12} />
                Save Preset
              </button>
              <button className="eq-reset-btn" onClick={handleEqReset}>
                <RotateCcw size={12} />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* ── Sound Enhancement ──────────────────────────────────────────────── */}
        <div className="settings-section">
          <div className="settings-section__title">Sound Enhancement</div>

          {/* Bass Boost */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">Bass Boost</span>
              <span className="enhancement-card__desc">Low-shelf boost at 100 Hz</span>
            </div>
            <div className="enhancement-card__controls">
              {se.bassBoost && (
                <input
                  type="range"
                  className="enhancement-gain-slider"
                  min={1}
                  max={12}
                  step={1}
                  value={se.bassBoostGain}
                  onChange={(e) => handleBassBoostGain(Number(e.target.value))}
                />
              )}
              <ToggleSwitch on={se.bassBoost} onChange={handleBassBoostToggle} />
            </div>
          </div>

          {/* Loudness Normalization — 3-mode dropdown */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">
                <Gauge size={13} style={{ marginRight: 4, opacity: 0.5 }} />
                Loudness Normalization
              </span>
              <span className="enhancement-card__desc">
                {se.loudnessNorm === 'gentle' ? 'Gentle — preserves dynamics (~-14 LUFS)' :
                 se.loudnessNorm === 'aggressive' ? 'Aggressive — consistent volume (~-24 LUFS)' :
                 'Dynamic range compression for consistent volume'}
              </span>
            </div>
            <div className="enhancement-card__controls">
              <select
                className="enhancement-select"
                value={se.loudnessNorm}
                onChange={(e) => handleLoudnessChange(e.target.value as LoudnessNormMode)}
              >
                <option value="off">Off</option>
                <option value="gentle">Gentle</option>
                <option value="aggressive">Aggressive</option>
              </select>
            </div>
          </div>
        </div>

        {/* ── Spatial Audio ───────────────────────────────────────────────────── */}
        <div className="settings-section">
          <div className="settings-section__title">
            <Headphones size={14} style={{ marginRight: 6, opacity: 0.6 }} />
            Spatial Audio
          </div>

          {/* Stereo Widening */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">Stereo Widening</span>
              <span className="enhancement-card__desc">Mid/side processing — wider soundstage</span>
            </div>
            <div className="enhancement-card__controls">
              {se.stereoWidening && (
                <input
                  type="range"
                  className="enhancement-gain-slider"
                  min={10}
                  max={100}
                  step={5}
                  value={se.stereoWideningAmount}
                  onChange={(e) => handleStereoWideningAmount(Number(e.target.value))}
                />
              )}
              <ToggleSwitch on={se.stereoWidening} onChange={handleStereoWideningToggle} />
            </div>
          </div>

          {/* Haas Effect */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">Haas Effect</span>
              <span className="enhancement-card__desc">Sub-millisecond delay for natural width perception</span>
            </div>
            <div className="enhancement-card__controls">
              {se.haasEffectEnabled && (
                <div className="enhancement-inline-slider">
                  <input
                    type="range"
                    className="enhancement-gain-slider"
                    min={0.1}
                    max={0.7}
                    step={0.05}
                    value={se.haasDelayMs}
                    onChange={(e) => handleHaasDelay(Number(e.target.value))}
                  />
                  <span className="enhancement-value-label">{se.haasDelayMs.toFixed(1)}ms</span>
                </div>
              )}
              <ToggleSwitch on={se.haasEffectEnabled} onChange={handleHaasToggle} />
            </div>
          </div>

          {/* Crossfeed */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">Crossfeed</span>
              <span className="enhancement-card__desc">Reduces in-head feel on headphones — speaker-like imaging</span>
            </div>
            <div className="enhancement-card__controls">
              {se.crossfeedEnabled && (
                <input
                  type="range"
                  className="enhancement-gain-slider"
                  min={10}
                  max={100}
                  step={5}
                  value={se.crossfeedAmount}
                  onChange={(e) => handleCrossfeedAmount(Number(e.target.value))}
                />
              )}
              <ToggleSwitch on={se.crossfeedEnabled} onChange={handleCrossfeedToggle} />
            </div>
          </div>
        </div>

        {/* ── Playback ────────────────────────────────────────────────────────── */}
        <div className="settings-section">
          <div className="settings-section__title">
            <Timer size={14} style={{ marginRight: 6, opacity: 0.6 }} />
            Playback
          </div>

          {/* Crossfade */}
          <div className="enhancement-card">
            <div className="enhancement-card__info">
              <span className="enhancement-card__title">Crossfade</span>
              <span className="enhancement-card__desc">Smooth fade-out/fade-in between tracks</span>
            </div>
            <div className="enhancement-card__controls">
              {se.crossfadeEnabled && (
                <div className="enhancement-inline-slider">
                  <input
                    type="range"
                    className="enhancement-gain-slider"
                    min={1}
                    max={12}
                    step={1}
                    value={se.crossfadeDuration}
                    onChange={(e) => handleCrossfadeDuration(Number(e.target.value))}
                  />
                  <span className="enhancement-value-label">{se.crossfadeDuration}s</span>
                </div>
              )}
              <ToggleSwitch on={se.crossfadeEnabled} onChange={handleCrossfadeToggle} />
            </div>
          </div>
        </div>
      </>
    )
  }

  const renderShortcuts = (): React.ReactNode => {
    const shortcutDefs: Array<{ key: string; label: string; desc: string }> = [
      { key: 'togglePlay', label: 'Play / Pause', desc: 'Toggle playback' },
      { key: 'next', label: 'Next Track', desc: 'Skip to next' },
      { key: 'previous', label: 'Previous Track', desc: 'Skip to previous' },
      { key: 'stop', label: 'Stop', desc: 'Stop playback' },
      { key: 'miniPlayer', label: 'Mini Player', desc: 'Toggle mini player' },
    ]

    return (
      <div className="settings-section">
        <div className="settings-section__title">Keyboard Shortcuts</div>
        {shortcutDefs.map((s) => (
          <div className="settings-row" key={s.key}>
            <div className="settings-row__label">
              <span className="settings-row__label-text">{s.label}</span>
              <span className="settings-row__label-desc">{s.desc}</span>
            </div>
            <ShortcutRecorder
              value={settings.shortcuts[s.key] ?? ''}
              onChange={(v) => handleShortcutChange(s.key, v)}
            />
          </div>
        ))}
      </div>
    )
  }

  const renderAbout = (): React.ReactNode => (
    <div className="about-container">
      <div className="about-logo">
        <svg viewBox="0 0 64 64" fill="none">
          <path
            d="M43.2 11.2C27.2 11.2 14.4 24 14.4 40C14.4 46.4 16.6 52.2 20.2 56.6C10.6 51.8 4.8 42.2 4.8 32C4.8 17 17 4.8 32 4.8C41.6 4.8 49.9 9.9 54.4 17.6C51.2 13.4 47.4 11.2 43.2 11.2Z"
            fill="var(--luna-accent)"
          />
        </svg>
      </div>
      <div className="about-name">Luna Music</div>
      <div className="about-version">v0.1.0</div>
      <div className="about-description">
        A premium desktop client for YouTube Music with custom UI,
        equalizer, and seamless playback experience.
      </div>
      <div className="about-credits">
        Built with Electron, React & TypeScript
      </div>
    </div>
  )

  const tabContent: Record<SettingsTab, () => React.ReactNode> = {
    general: renderGeneral,
    appearance: renderAppearance,
    playback: renderPlayback,
    shortcuts: renderShortcuts,
    about: renderAbout,
  }

  const activeTabDef = TABS.find((t) => t.id === activeTab)!

  return (
    <div
      className={`settings-overlay${isOpen ? ' settings-overlay--open' : ''}`}
      onClick={handleOverlayClick}
    >
      <div className="settings-modal">
        {/* ── Sidebar ──────────────────────────────────────────────────────── */}
        <div className="settings-sidebar">
          <div className="settings-sidebar__title">Settings</div>
          <nav className="settings-sidebar__nav">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                className={`settings-tab-btn${activeTab === tab.id ? ' settings-tab-btn--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="settings-tab-btn__icon">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* ── Content ──────────────────────────────────────────────────────── */}
        <div className="settings-content">
          <div className="settings-content__header">
            <h2 className="settings-content__title">{activeTabDef.label}</h2>
            <button className="settings-close-btn" onClick={onClose} title="Close" aria-label="Close settings">
              <X size={18} />
            </button>
          </div>
          <div className="settings-content__body">{tabContent[activeTab]()}</div>
        </div>
      </div>
    </div>
  )
}

export default Settings
