// ─── Luna Music — FLAC Codec Service ─────────────────────────────────────────
// Provides lossless audio decode/encode using libflacjs (WASM variant).
//
// Use cases:
//   1. Local FLAC file playback — decode to WAV, play via <audio> element
//   2. Future: audio export with full pipeline processing (Phase 3)

import { readFileSync, writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import { randomBytes } from 'crypto'

// libflacjs types (minimal — the library doesn't ship TS declarations)
interface FlacEncoder {
  create_libflac_encoder: (
    sampleRate: number,
    channels: number,
    bitsPerSample: number,
    compression: number,
    totalSamples: number,
    isVerify: number,
  ) => number
  init_encoder_stream: (encoder: number, writeCallback: number) => number
  FLAC__stream_encoder_process_interleaved: (
    encoder: number,
    buffer: Int32Array,
    samples: number,
  ) => number
  FLAC__stream_encoder_finish: (encoder: number) => number
  FLAC__stream_encoder_delete: (encoder: number) => void
}

interface FlacDecoder {
  create_libflac_decoder: (isOgg: number) => number
  init_decoder_stream: (
    decoder: number,
    readCallback: number,
    writeCallback: number,
    errorCallback: number,
    metadataCallback: number,
  ) => number
  FLAC__stream_decoder_process_until_end_of_stream: (decoder: number) => number
  FLAC__stream_decoder_finish: (decoder: number) => number
  FLAC__stream_decoder_delete: (decoder: number) => void
}

interface LibFlac extends FlacEncoder, FlacDecoder {
  isReady: () => boolean
  on: (event: string, callback: () => void) => void
}

// ─── State ──────────────────────────────────────────────────────────────────

let Flac: LibFlac | null = null
let flacReady = false

// ─── Init ───────────────────────────────────────────────────────────────────

async function ensureFlac(): Promise<LibFlac> {
  if (Flac && flacReady) return Flac

  // Dynamic import — WASM variant for best performance
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const factory = require('libflacjs')
  Flac = factory('min.wasm') as LibFlac

  if (Flac.isReady()) {
    flacReady = true
    return Flac
  }

  return new Promise<LibFlac>((resolve) => {
    Flac!.on('ready', () => {
      flacReady = true
      console.log('[Luna FLAC] libflacjs WASM ready')
      resolve(Flac!)
    })
  })
}

// ─── FLAC → WAV Decode ──────────────────────────────────────────────────────

/**
 * Decode a FLAC file to a temporary WAV file.
 * Returns the path to the temp WAV — caller is responsible for cleanup.
 */
export async function decodeFLACtoWAV(flacPath: string): Promise<string> {
  const flac = await ensureFlac()

  // Read FLAC file
  const flacData = readFileSync(flacPath)
  const flacBuffer = new Uint8Array(flacData)

  // Decode state
  let sampleRate = 0
  let channels = 0
  let bitsPerSample = 0
  const pcmChunks: Int32Array[] = []
  let readOffset = 0

  // Create decoder
  const decoder = flac.create_libflac_decoder(0) // 0 = native FLAC (not Ogg)
  if (!decoder) throw new Error('[Luna FLAC] Failed to create decoder')

  // Read callback — feeds FLAC data to the decoder
  const readCb = function (bufferSize: number): { buffer: Uint8Array; readDataLength: number; error: boolean } {
    const remaining = flacBuffer.length - readOffset
    const toRead = Math.min(bufferSize, remaining)
    const chunk = flacBuffer.subarray(readOffset, readOffset + toRead)
    readOffset += toRead
    return {
      buffer: chunk,
      readDataLength: toRead,
      error: false,
    }
  }

  // Write callback — receives decoded PCM samples
  const writeCb = function (decodedData: Int32Array[]): void {
    // decodedData is an array of channel buffers (Int32Array per channel)
    // Interleave them
    if (decodedData.length === 0) return
    const samplesPerChannel = decodedData[0].length
    const interleaved = new Int32Array(samplesPerChannel * decodedData.length)
    for (let s = 0; s < samplesPerChannel; s++) {
      for (let c = 0; c < decodedData.length; c++) {
        interleaved[s * decodedData.length + c] = decodedData[c][s]
      }
    }
    pcmChunks.push(interleaved)
  }

  // Metadata callback — capture stream info
  const metadataCb = function (metadata: { sampleRate: number; channels: number; bitsPerSample: number }): void {
    sampleRate = metadata.sampleRate
    channels = metadata.channels
    bitsPerSample = metadata.bitsPerSample
    console.log(`[Luna FLAC] Stream info: ${sampleRate}Hz, ${channels}ch, ${bitsPerSample}bit`)
  }

  // Error callback
  const errorCb = function (errorCode: number, errorDescription: string): void {
    console.error(`[Luna FLAC] Decode error ${errorCode}: ${errorDescription}`)
  }

  try {
    // Init decoder stream
    const initResult = flac.init_decoder_stream(
      decoder,
      readCb as unknown as number,
      writeCb as unknown as number,
      errorCb as unknown as number,
      metadataCb as unknown as number,
    )
    if (initResult !== 0) throw new Error(`[Luna FLAC] init_decoder_stream failed: ${initResult}`)

    // Process until end of stream
    const ok = flac.FLAC__stream_decoder_process_until_end_of_stream(decoder)
    if (!ok) throw new Error('[Luna FLAC] process_until_end_of_stream failed')

    // Finish
    flac.FLAC__stream_decoder_finish(decoder)
    flac.FLAC__stream_decoder_delete(decoder)
  } catch (err) {
    try { flac.FLAC__stream_decoder_delete(decoder) } catch { /* ignore */ }
    throw err
  }

  if (!sampleRate || !channels || !bitsPerSample) {
    throw new Error('[Luna FLAC] No stream metadata received — file may be invalid')
  }

  // Merge all PCM chunks
  const totalSamples = pcmChunks.reduce((sum, c) => sum + c.length, 0)
  const bytesPerSample = bitsPerSample <= 16 ? 2 : 4
  const dataSize = totalSamples * bytesPerSample

  // Build WAV header
  const wavHeader = new ArrayBuffer(44)
  const view = new DataView(wavHeader)

  const writeString = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)       // file size - 8
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)                  // fmt chunk size
  view.setUint16(20, 1, true)                   // PCM format
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channels * bytesPerSample, true) // byte rate
  view.setUint16(32, channels * bytesPerSample, true) // block align
  view.setUint16(34, bytesPerSample * 8, true)  // bits per sample
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  // Build WAV data
  const wavData = Buffer.alloc(44 + dataSize)
  Buffer.from(wavHeader).copy(wavData, 0)

  let writePos = 44
  for (const chunk of pcmChunks) {
    for (let i = 0; i < chunk.length; i++) {
      if (bytesPerSample === 2) {
        // Clamp to 16-bit range
        const val = Math.max(-32768, Math.min(32767, chunk[i]))
        wavData.writeInt16LE(val, writePos)
      } else {
        wavData.writeInt32LE(chunk[i], writePos)
      }
      writePos += bytesPerSample
    }
  }

  // Write to temp file
  const tempDir = app.getPath('temp')
  const tempName = `luna-flac-${randomBytes(8).toString('hex')}.wav`
  const tempPath = join(tempDir, tempName)
  writeFileSync(tempPath, wavData)

  console.log(`[Luna FLAC] Decoded to WAV: ${tempPath} (${(wavData.length / 1024 / 1024).toFixed(1)} MB)`)
  return tempPath
}

/**
 * Clean up a temporary WAV file created by decodeFLACtoWAV.
 */
export function cleanupTempWAV(wavPath: string): void {
  try {
    unlinkSync(wavPath)
  } catch {
    // ignore — already deleted or never existed
  }
}
