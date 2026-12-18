/**
 * Turn any photo file into something the browser can decode.
 *
 * - JPEG, PNG, WebP, AVIF, GIF, BMP: decoded natively.
 * - HEIC/HEIF: native on Safari; elsewhere converted with libheif (heic-to).
 * - TIFF: native on Safari; elsewhere decoded with UTIF.
 * - Camera RAW (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, ...): developed with
 *   LibRaw (WebAssembly, in a worker) using the camera's white balance, with the
 *   embedded preview JPEG as a fallback.
 *
 * Converted files become high quality JPEGs; the heavy decoders load only when needed.
 */
import { decodeBlob } from './image'

export const RAW_EXTENSIONS = [
  'dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'raf', 'orf', 'rw2', 'rwl', 'pef', 'ptx',
  'srw', 'x3f', '3fr', 'fff', 'iiq', 'erf', 'kdc', 'dcr', 'mrw', 'mos', 'mef', 'raw', 'nksc', 'gpr',
]
const HEIC_EXTENSIONS = ['heic', 'heif', 'hif']
const TIFF_EXTENSIONS = ['tif', 'tiff']
const NATIVE_EXTENSIONS = ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'avif', 'gif', 'bmp', 'jxl']

/** Value for <input accept>: every image type plus extensions some OSes don't map to image/*. */
export const ACCEPT_ATTR = [
  'image/*',
  ...[...HEIC_EXTENSIONS, ...TIFF_EXTENSIONS, ...RAW_EXTENSIONS, ...NATIVE_EXTENSIONS].map((e) => '.' + e),
].join(',')

export type FormatKind = 'native' | 'heic' | 'tiff' | 'raw' | 'unknown'

function ext(name: string) {
  return name.toLowerCase().split('.').pop() ?? ''
}

/** Identify the format from magic bytes first, then the file extension. */
export async function detectFormat(file: Blob & { name?: string }): Promise<FormatKind> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to))
  const e = ext(file.name ?? '')
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12)
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'heif'].includes(brand)) return 'heic'
    if (brand === 'crx ') return 'raw' // Canon CR3
    if (brand.startsWith('avi')) return 'native'
  }
  const tiffMagic = (head[0] === 0x49 && head[1] === 0x49) || (head[0] === 0x4d && head[1] === 0x4d)
  if (RAW_EXTENSIONS.includes(e)) return 'raw' // most RAW files are TIFF-based, so check the name first
  if (ascii(0, 4) === 'FUJI') return 'raw'
  if (tiffMagic) return 'tiff'
  if (HEIC_EXTENSIONS.includes(e)) return 'heic'
  if (TIFF_EXTENSIONS.includes(e)) return 'tiff'
  if (NATIVE_EXTENSIONS.includes(e) || (file.type.startsWith('image/') && !file.type.includes('heic'))) return 'native'
  return 'unknown'
}

function rgbaToJpeg(rgba: Uint8ClampedArray, w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal mengonversi foto'))), 'image/jpeg', 0.95))
}

async function canDecode(blob: Blob) {
  try {
    await decodeBlob(blob)
    return true
  } catch {
    return false
  }
}

async function convertHeic(file: Blob): Promise<Blob> {
  const { heicTo } = await import('heic-to')
  return heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 })
}

async function convertTiff(file: Blob): Promise<Blob> {
  const UTIF = (await import('utif2')).default
  const buf = await file.arrayBuffer()
  const ifds = UTIF.decode(buf)
  // pick the largest image (TIFFs often carry a thumbnail too)
  let best = ifds[0]
  let bestArea = 0
  for (const ifd of ifds) {
    UTIF.decodeImage(buf, ifd)
    const area = (ifd.width ?? 0) * (ifd.height ?? 0)
    if (area > bestArea) {
      best = ifd
      bestArea = area
    }
  }
  if (!best || !bestArea) throw new Error('TIFF kosong')
  const rgba = UTIF.toRGBA8(best)
  return rgbaToJpeg(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), best.width!, best.height!)
}

async function convertRaw(file: Blob): Promise<Blob> {
  const { default: LibRaw } = await import('libraw-wasm')
  const raw = new LibRaw()
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    try {
      await raw.open(bytes.slice(), { useCameraWb: true, outputBps: 8, userQual: 3, outputColor: 1 })
      const img = await raw.imageData()
      if (img && img.width && img.height && img.data) {
        const { width: w, height: h, colors } = img
        const src = img.data as Uint8Array
        const rgba = new Uint8ClampedArray(w * h * 4)
        for (let i = 0, j = 0; i < w * h; i++, j += colors) {
          rgba[i * 4] = src[j]
          rgba[i * 4 + 1] = src[j + (colors > 1 ? 1 : 0)]
          rgba[i * 4 + 2] = src[j + (colors > 2 ? 2 : 0)]
          rgba[i * 4 + 3] = 255
        }
        console.info(`RAW developed with LibRaw: ${w}x${h}`)
        return await rgbaToJpeg(rgba, w, h)
      }
    } catch (e) {
      console.warn('LibRaw could not develop this file, using its embedded preview', e)
    }
    await raw.open(bytes.slice(), {})
    const thumb = (await raw.thumbnailData()) as { data?: Uint8Array; format?: string } | Uint8Array | undefined
    const data = thumb instanceof Uint8Array ? thumb : thumb?.data
    if (data?.length) {
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })
      if (await canDecode(blob)) return blob
    }
    throw new Error('RAW tidak bisa dibaca')
  } finally {
    raw.dispose()
  }
}

export interface Prepared {
  blob: Blob
  converted: FormatKind | null
}

/** Return a blob the browser can decode, converting when needed. */
export async function prepareImage(file: File, onStatus?: (s: string) => void): Promise<Prepared> {
  const kind = await detectFormat(file)
  if (kind === 'raw') {
    onStatus?.(`Memproses RAW ${file.name}…`)
    return { blob: await convertRaw(file), converted: 'raw' }
  }
  if (await canDecode(file)) return { blob: file, converted: null }
  if (kind === 'heic') {
    onStatus?.(`Mengonversi HEIC ${file.name}…`)
    return { blob: await convertHeic(file), converted: 'heic' }
  }
  if (kind === 'tiff') {
    onStatus?.(`Mengonversi TIFF ${file.name}…`)
    return { blob: await convertTiff(file), converted: 'tiff' }
  }
  throw new Error('Format belum didukung')
}
