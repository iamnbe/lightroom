import { describe, expect, it } from 'vitest'
import { ACCEPT_ATTR, detectFormat } from '../formats'

const file = (bytes: number[] | string, name: string, type = '') => {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes)
  return Object.assign(new Blob([data], { type }), { name })
}
const ftyp = (brand: string) => file([0, 0, 0, 24, ...new TextEncoder().encode('ftyp' + brand), 0, 0, 0, 0], 'x')

describe('detectFormat', () => {
  it('recognises HEIC from its brand even without an extension', async () => {
    expect(await detectFormat(ftyp('heic'))).toBe('heic')
    expect(await detectFormat(ftyp('mif1'))).toBe('heic')
  })
  it('recognises Canon CR3 and Fuji RAF as RAW', async () => {
    expect(await detectFormat(ftyp('crx '))).toBe('raw')
    expect(await detectFormat(file('FUJIFILMCCD-RAW ', 'a.raf'))).toBe('raw')
  })
  it('treats TIFF-based RAW files by extension, plain TIFF otherwise', async () => {
    expect(await detectFormat(file([0x49, 0x49, 42, 0], 'IMG_1.CR2'))).toBe('raw')
    expect(await detectFormat(file([0x4d, 0x4d, 0, 42], 'DSC.NEF'))).toBe('raw')
    expect(await detectFormat(file([0x49, 0x49, 42, 0], 'scan.tif'))).toBe('tiff')
  })
  it('leaves browser formats alone', async () => {
    expect(await detectFormat(file([0xff, 0xd8, 0xff], 'a.jpg', 'image/jpeg'))).toBe('native')
    expect(await detectFormat(ftyp('avif'))).toBe('native')
  })
  it('lists RAW and HEIC extensions in the file picker filter', () => {
    for (const e of ['.heic', '.dng', '.cr3', '.nef', '.arw', '.tiff']) expect(ACCEPT_ATTR).toContain(e)
  })
})
