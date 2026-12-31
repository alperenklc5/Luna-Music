import { useState, useEffect, useRef, useMemo } from 'react'
import { Vibrant } from 'node-vibrant/browser'

/**
 * Palette extracted from album art via node-vibrant.
 * Used for ambient gradient system and dynamic accent theming.
 */
export interface DynamicPalette {
  /** Most saturated, prominent color — used as primary ambient layer */
  vibrant: string | null
  /** Subdued, darker color — used as secondary ambient layer */
  darkMuted: string | null
  /** Dark vibrant variant — deep saturated shadow tone */
  darkVibrant: string | null
  /** Light vibrant — for rare highlight use */
  lightVibrant: string | null
  /** Raw RGB values for compositing (Vibrant swatch) */
  vibrantRgb: [number, number, number] | null
  /** Raw RGB values for compositing (DarkMuted swatch) */
  darkMutedRgb: [number, number, number] | null
}

const EMPTY_PALETTE: DynamicPalette = {
  vibrant: null,
  darkMuted: null,
  darkVibrant: null,
  lightVibrant: null,
  vibrantRgb: null,
  darkMutedRgb: null,
}

/**
 * Extracts a rich color palette from album art using node-vibrant.
 * Sets CSS custom properties on :root for the ambient gradient system:
 *   --luna-ambient-1  (Vibrant @ 20% opacity)
 *   --luna-ambient-2  (DarkMuted @ 40% opacity)
 *   --luna-dynamic-accent (Vibrant hex for UI elements)
 *   --luna-dynamic-glow   (Vibrant @ 15% opacity)
 *
 * Transitions are handled by CSS (1200ms on the consuming elements).
 */
export function useDynamicColor(albumArtUrl: string | undefined): DynamicPalette {
  const [palette, setPalette] = useState<DynamicPalette>(EMPTY_PALETTE)
  const lastUrl = useRef('')
  const abortRef = useRef(0)

  useEffect(() => {
    if (!albumArtUrl || albumArtUrl === lastUrl.current) return
    lastUrl.current = albumArtUrl

    const requestId = ++abortRef.current

    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = async () => {
      if (abortRef.current !== requestId) return

      try {
        const vibrantResult = await Vibrant.from(img)
          .quality(3)
          .maxColorCount(64)
          .getPalette()

        if (abortRef.current !== requestId) return

        const vSwatch = vibrantResult.Vibrant
        const dmSwatch = vibrantResult.DarkMuted
        const dvSwatch = vibrantResult.DarkVibrant
        const lvSwatch = vibrantResult.LightVibrant

        const vRgb = vSwatch ? [vSwatch.r, vSwatch.g, vSwatch.b] as [number, number, number] : null
        const dmRgb = dmSwatch ? [dmSwatch.r, dmSwatch.g, dmSwatch.b] as [number, number, number] : null

        const newPalette: DynamicPalette = {
          vibrant: vSwatch ? `rgb(${vSwatch.r}, ${vSwatch.g}, ${vSwatch.b})` : null,
          darkMuted: dmSwatch ? `rgb(${dmSwatch.r}, ${dmSwatch.g}, ${dmSwatch.b})` : null,
          darkVibrant: dvSwatch ? `rgb(${dvSwatch.r}, ${dvSwatch.g}, ${dvSwatch.b})` : null,
          lightVibrant: lvSwatch ? `rgb(${lvSwatch.r}, ${lvSwatch.g}, ${lvSwatch.b})` : null,
          vibrantRgb: vRgb,
          darkMutedRgb: dmRgb,
        }

        setPalette(newPalette)

        // Set CSS custom properties on :root for ambient gradient system
        const root = document.documentElement

        if (vRgb) {
          root.style.setProperty('--luna-ambient-1', `rgba(${vRgb[0]}, ${vRgb[1]}, ${vRgb[2]}, 0.20)`)
          root.style.setProperty('--luna-dynamic-accent', `rgb(${vRgb[0]}, ${vRgb[1]}, ${vRgb[2]})`)
          root.style.setProperty('--luna-dynamic-glow', `rgba(${vRgb[0]}, ${vRgb[1]}, ${vRgb[2]}, 0.15)`)
        } else {
          root.style.setProperty('--luna-ambient-1', 'rgba(124, 92, 255, 0.20)')
          root.style.setProperty('--luna-dynamic-accent', '#7C5CFF')
          root.style.setProperty('--luna-dynamic-glow', 'rgba(124, 92, 255, 0.15)')
        }

        if (dmRgb) {
          root.style.setProperty('--luna-ambient-2', `rgba(${dmRgb[0]}, ${dmRgb[1]}, ${dmRgb[2]}, 0.40)`)
        } else {
          root.style.setProperty('--luna-ambient-2', 'rgba(124, 92, 255, 0.10)')
        }
      } catch {
        if (abortRef.current !== requestId) return
        setPalette(EMPTY_PALETTE)
      }
    }

    img.onerror = () => {
      if (abortRef.current !== requestId) return
      setPalette(EMPTY_PALETTE)
    }

    img.src = albumArtUrl
  }, [albumArtUrl])

  return palette
}
