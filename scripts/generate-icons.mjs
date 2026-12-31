/**
 * Luna Music — Icon Generator
 * Ay (crescent moon) + müzik nota kombinasyonu, minimalist, mor/mavi tonlarda.
 * SVG → PNG (çeşitli boyutlar) → ICO
 */

import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ICONS_DIR = join(__dirname, '..', 'assets', 'icons')

mkdirSync(ICONS_DIR, { recursive: true })

// ── Main App Icon SVG (512x512) ──────────────────────────────────────────────
// Crescent moon with a music note, gradient purple/blue
const mainIconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#1a1a2e"/>
      <stop offset="100%" style="stop-color:#0B0B10"/>
    </linearGradient>
    <linearGradient id="moon" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#9B8AFF"/>
      <stop offset="100%" style="stop-color:#7B68EE"/>
    </linearGradient>
    <linearGradient id="note" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#C4B5FD"/>
      <stop offset="100%" style="stop-color:#A78BFA"/>
    </linearGradient>
    <filter id="glow">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feComposite in="SourceGraphic" in2="blur" operator="over"/>
    </filter>
  </defs>

  <!-- Background circle -->
  <circle cx="256" cy="256" r="256" fill="url(#bg)"/>

  <!-- Subtle outer ring -->
  <circle cx="256" cy="256" r="240" fill="none" stroke="#7B68EE" stroke-width="2" opacity="0.3"/>

  <!-- Crescent Moon -->
  <g filter="url(#glow)">
    <!-- Main moon circle -->
    <circle cx="230" cy="230" r="130" fill="url(#moon)" opacity="0.95"/>
    <!-- Shadow circle to create crescent -->
    <circle cx="280" cy="190" r="110" fill="url(#bg)"/>
  </g>

  <!-- Music Note (eighth note) -->
  <g transform="translate(280, 200)" filter="url(#glow)">
    <!-- Note stem -->
    <rect x="60" y="0" width="8" height="150" rx="4" fill="url(#note)"/>
    <!-- Note flag -->
    <path d="M68,0 Q110,20 100,70 Q95,50 68,40 Z" fill="url(#note)" opacity="0.9"/>
    <!-- Note head -->
    <ellipse cx="40" cy="155" rx="32" ry="24" transform="rotate(-20, 40, 155)" fill="url(#note)"/>
  </g>

  <!-- Subtle stars/dots for ambiance -->
  <circle cx="120" cy="100" r="3" fill="#C4B5FD" opacity="0.5"/>
  <circle cx="380" cy="120" r="2" fill="#C4B5FD" opacity="0.4"/>
  <circle cx="150" cy="380" r="2.5" fill="#C4B5FD" opacity="0.3"/>
  <circle cx="400" cy="350" r="2" fill="#C4B5FD" opacity="0.35"/>
</svg>
`

// ── Tray Icon SVG (simple, high contrast for small sizes) ───────────────────
const trayIconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
  <defs>
    <linearGradient id="tmoon" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#B8A9FF"/>
      <stop offset="100%" style="stop-color:#7B68EE"/>
    </linearGradient>
  </defs>

  <!-- Crescent Moon (simplified) -->
  <circle cx="13" cy="14" r="10" fill="url(#tmoon)"/>
  <circle cx="18" cy="10" r="8.5" fill="#1a1a2e"/>

  <!-- Small note -->
  <g transform="translate(18, 12)">
    <rect x="8" y="0" width="2" height="14" rx="1" fill="#C4B5FD"/>
    <path d="M10,0 Q16,3 14,8 Q13,6 10,5 Z" fill="#C4B5FD" opacity="0.9"/>
    <ellipse cx="5" cy="14.5" rx="4.5" ry="3.2" transform="rotate(-20, 5, 14.5)" fill="#C4B5FD"/>
  </g>
</svg>
`

async function generate() {
  console.log('Generating Luna Music icons...')

  // ── Main icon at various sizes ──────────────────────────────────────────
  const sizes = [512, 256, 128, 64, 48, 32, 16]
  const pngBuffers = {}

  for (const size of sizes) {
    const buf = await sharp(Buffer.from(mainIconSvg))
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()

    pngBuffers[size] = buf
    writeFileSync(join(ICONS_DIR, `icon-${size}.png`), buf)
    console.log(`  icon-${size}.png ✓`)
  }

  // icon.png — 512x512
  writeFileSync(join(ICONS_DIR, 'icon.png'), pngBuffers[512])
  console.log('  icon.png (512) ✓')

  // ── ICO (multi-size) ───────────────────────────────────────────────────
  const icoSizes = [256, 128, 64, 48, 32, 16]
  const icoInputs = icoSizes.map((s) => pngBuffers[s])
  const icoBuffer = await pngToIco(icoInputs)
  writeFileSync(join(ICONS_DIR, 'icon.ico'), icoBuffer)
  console.log('  icon.ico (multi-size) ✓')

  // ── Tray icons ─────────────────────────────────────────────────────────
  const tray32 = await sharp(Buffer.from(trayIconSvg))
    .resize(32, 32)
    .png()
    .toBuffer()
  writeFileSync(join(ICONS_DIR, 'tray.png'), tray32)
  console.log('  tray.png (32x32) ✓')

  const tray16 = await sharp(Buffer.from(trayIconSvg))
    .resize(16, 16)
    .png()
    .toBuffer()
  writeFileSync(join(ICONS_DIR, 'tray-16.png'), tray16)
  console.log('  tray-16.png (16x16) ✓')

  // Tray ICO for Windows (uses same tray SVG)
  const trayIcoBuffer = await pngToIco([tray32, tray16])
  writeFileSync(join(ICONS_DIR, 'tray.ico'), trayIcoBuffer)
  console.log('  tray.ico ✓')

  console.log('\nAll icons generated successfully!')
}

generate().catch((err) => {
  console.error('Icon generation failed:', err)
  process.exit(1)
})
