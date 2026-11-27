import { describe, expect, it } from 'vitest'
import { readSamples, sampleCount, toRgba, waterfallGrid } from './waterfall.js'

const h8 = { nchans: 4, nbits: 8 }

describe('sampleCount', () => {
  it('divides the payload into whole spectra', () => {
    expect(sampleCount(12, h8)).toBe(3)
    expect(sampleCount(32, { nchans: 4, nbits: 32 })).toBe(2)
  })
  it('rejects a partial spectrum', () => {
    expect(() => sampleCount(13, h8)).toThrow(/whole number/)
  })
  it('rejects an empty payload', () => {
    expect(() => sampleCount(0, h8)).toThrow('payload is empty')
  })
})

describe('readSamples', () => {
  it('reads 8-bit as unsigned bytes', () => {
    const s = readSamples(new Uint8Array([0, 255]).buffer, h8)
    expect(Array.from(s)).toEqual([0, 255])
  })
  it('reads 32-bit as float32', () => {
    const s = readSamples(new Float32Array([1.5, -2]).buffer, { nchans: 2, nbits: 32 })
    expect(Array.from(s)).toEqual([1.5, -2])
  })
  it('rejects other widths', () => {
    expect(() => readSamples(new ArrayBuffer(2), { nchans: 2, nbits: 16 })).toThrow(/16-bit/)
  })
})

describe('waterfallGrid', () => {
  // 2 time samples x 4 channels, time outermost: t0 = [1,2,3,4], t1 = [5,6,7,8]
  const samples = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])

  it('puts channels on rows and time on columns', () => {
    const g = waterfallGrid(samples, 4, 2, 1)
    expect([g.rows, g.cols]).toEqual([4, 2])
    // row r, column t is values[r * cols + t]
    expect(Array.from(g.values)).toEqual([1, 5, 2, 6, 3, 7, 4, 8])
  })

  it('averages channels into rows', () => {
    const g = waterfallGrid(samples, 4, 2, 2)
    expect([g.rows, g.cols]).toEqual([2, 2])
    expect(Array.from(g.values)).toEqual([1.5, 5.5, 3.5, 7.5])
  })
})

describe('toRgba', () => {
  it('gives 4 bytes per value with opaque alpha, low values darker than high', () => {
    const rgba = toRgba({ rows: 1, cols: 3, values: Float32Array.from([0, 50, 100]) })
    expect(rgba.length).toBe(12)
    expect([rgba[3], rgba[7], rgba[11]]).toEqual([255, 255, 255])
    const brightness = i => rgba[i] + rgba[i + 1] + rgba[i + 2]
    expect(brightness(0)).toBeLessThan(brightness(8))
  })
  it('copes with a flat image', () => {
    const rgba = toRgba({ rows: 1, cols: 2, values: Float32Array.from([7, 7]) })
    expect(rgba[3]).toBe(255)
  })
})
