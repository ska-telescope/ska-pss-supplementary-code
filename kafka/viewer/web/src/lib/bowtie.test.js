import { describe, expect, it } from 'vitest'
import { binColumns, bowtie, centreWindow, channelFrequencies, delaySamples, shadePartial, trialDms } from './bowtie.js'

const two = { nchans: 2, fch1: 1200, foff: -300, tsamp: 0.001, nbits: 32 }

describe('channelFrequencies', () => {
  it('steps from fch1 by foff', () => {
    expect(Array.from(channelFrequencies({ nchans: 3, fch1: 1200, foff: -0.5 }))).toEqual([1200, 1199.5, 1199])
  })
})

describe('delaySamples', () => {
  it('is zero for every channel at DM 0', () => {
    expect(Array.from(delaySamples(channelFrequencies(two), 0, two.tsamp))).toEqual([0, 0])
  })

  it('follows the cold plasma law relative to the top of the band', () => {
    // 4.1493775933609 * 2 * (1/0.9^2 - 1/1.2^2) = 4.48 ms, so 4 samples at 1 ms
    expect(Array.from(delaySamples(channelFrequencies(two), 2, two.tsamp))).toEqual([0, 4])
  })

  it('references the highest frequency when the band runs upwards', () => {
    const up = { nchans: 2, fch1: 900, foff: 300 }
    expect(Array.from(delaySamples(channelFrequencies(up), 2, 0.001))).toEqual([4, 0])
  })
})

describe('trialDms', () => {
  it('runs from twice the candidate DM down to 0, highest first', () => {
    const dms = trialDms(100, 5)
    expect(dms).toEqual([200, 150, 100, 50, 0])
  })

  it('uses 0 to 50 for a candidate at DM 0 or without a numeric DM', () => {
    expect(trialDms(0, 3)).toEqual([50, 25, 0])
    expect(trialDms('x', 3)).toEqual([50, 25, 0])
  })

  it('puts the candidate DM exactly on the middle row by default', () => {
    const dms = trialDms(100)
    expect(dms).toHaveLength(129)
    expect(dms[64]).toBe(100)
  })
})

describe('bowtie', () => {
  const one = { nchans: 1, fch1: 1200, foff: -1, tsamp: 0.001, nbits: 32 }

  it('normalises by the true median and MAD, averaging the middle pair for even counts', () => {
    // median 2.5, absolute deviations 1.5, 0.5, 0.5, 7.5 so MAD 1
    const g = bowtie(Float32Array.from([1, 2, 3, 10]), one, 4, [0])
    const sigma = 1.4826
    Array.from(g.values).forEach((v, t) => expect(v).toBeCloseTo(([1, 2, 3, 10][t] - 2.5) / sigma, 5))
  })

  it('matches a sort-based median and MAD on tied data of odd and even length', () => {
    const sortedMedian = a => {
      const b = Float64Array.from(a).sort()
      const m = b.length >> 1
      return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2
    }
    for (const n of [7, 8, 31, 64]) {
      const x = Float32Array.from({ length: n }, (_, i) => (i * 37) % 11) // many ties
      const med = sortedMedian(x)
      const mad = sortedMedian(Array.from(x, v => Math.abs(v - med)))
      const g = bowtie(x, one, n, [0])
      Array.from(g.values).forEach((v, t) => expect(v).toBeCloseTo((x[t] - med) / (1.4826 * mad), 4))
    }
  })

  it('gives the same output when a channel is scaled by 10', () => {
    const nsamples = 16
    const plain = new Float32Array(2 * nsamples)
    for (let i = 0; i < plain.length; i++) plain[i] = Math.sin(i * 1.7) * 3 + (i % 5)
    const scaled = plain.map((v, i) => (i % 2 === 1 ? v * 10 : v))
    const a = bowtie(plain, two, nsamples, [0, 2])
    const b = bowtie(scaled, two, nsamples, [0, 2])
    Array.from(a.values).forEach((v, i) => expect(b.values[i]).toBeCloseTo(v, 4))
    expect(Array.from(b.coverage)).toEqual(Array.from(a.coverage))
  })

  it('records the fraction of channels inside the payload', () => {
    const samples = new Float32Array(2 * 10)
    const g = bowtie(samples, two, 10, [2])
    // channel 1 is delayed 4 samples, so output times run from -4; it is inside the
    // payload for t = -4 to 5, channel 0 for t = 0 to 9
    expect(g.tMin).toBe(-4)
    expect(g.cols).toBe(14)
    expect(g.rows).toBe(1)
    const at = t => g.coverage[t - g.tMin]
    expect(at(-4)).toBe(0.5)
    expect(at(-1)).toBe(0.5)
    expect(at(0)).toBe(1)
    expect(at(5)).toBe(1)
    expect(at(6)).toBe(0.5)
    expect(at(9)).toBe(0.5)
  })

  it('puts the pulse at earlier output times for trial DMs above its own', () => {
    const header = { nchans: 64, fch1: 1200, foff: -4.8, tsamp: 0.001, nbits: 32 }
    const nsamples = 120
    const t0 = 10
    const freqs = channelFrequencies(header)
    const samples = new Float32Array(header.nchans * nsamples)
    const d20 = delaySamples(freqs, 20, header.tsamp)
    for (let ch = 0; ch < header.nchans; ch++) samples[(t0 + d20[ch]) * header.nchans + ch] = 100

    // at DM 40 channel c sees the pulse at t = t0 + d20[c] - d40[c], negative low in the band
    const d40 = delaySamples(freqs, 40, header.tsamp)
    const expected = new Set(Array.from(d40, (d, ch) => t0 + d20[ch] - d))
    expect(Math.min(...expected)).toBeLessThan(0)
    const g = bowtie(samples, header, nsamples, [40])
    const lit = new Set()
    g.values.forEach((v, j) => { if (v > 0) lit.add(j + g.tMin) })
    expect([...lit].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b))
  })

  it('subtracts each channel median so a constant offset vanishes', () => {
    const samples = new Float32Array([5, 9, 5, 9, 5, 9, 5, 9]) // 4 samples, channel 0 = 5, channel 1 = 9
    const g = bowtie(samples, two, 4, [0])
    expect(Array.from(g.values)).toEqual([0, 0, 0, 0])
  })

  it('is brightest at the injected DM and arrival time', () => {
    const header = { nchans: 64, fch1: 1200, foff: -4.8, tsamp: 0.001, nbits: 32 }
    const nsamples = 120
    const t0 = 10
    const samples = new Float32Array(header.nchans * nsamples)
    const delays = delaySamples(channelFrequencies(header), 20, header.tsamp)
    for (let ch = 0; ch < header.nchans; ch++) samples[(t0 + delays[ch]) * header.nchans + ch] = 100

    const dms = trialDms(20)
    const g = bowtie(samples, header, nsamples, dms)
    let best = 0
    for (let i = 1; i < g.values.length; i++) if (g.values[i] > g.values[best]) best = i
    const step = dms[0] / (dms.length - 1)
    // neighbouring trials can round to the same delays, so allow two steps
    expect(Math.abs(g.dms[Math.floor(best / g.cols)] - 20)).toBeLessThanOrEqual(2 * step)
    expect((best % g.cols) + g.tMin).toBe(t0)
  })
})

describe('binColumns', () => {
  const grid = {
    rows: 1, cols: 5, dms: [7],
    values: Float32Array.from([1, 3, 5, 7, 9]),
    coverage: Float32Array.from([1, 1, 1, 0.5, 1]),
  }

  it('averages values and keeps the lowest coverage, dropping leftover columns', () => {
    const b = binColumns(grid, 2)
    expect(b.cols).toBe(2)
    expect(Array.from(b.values)).toEqual([2, 6])
    expect(Array.from(b.coverage)).toEqual([1, 0.5])
    expect(b.dms).toEqual([7])
  })

  it('keeps the time of the first column', () => {
    expect(binColumns({ ...grid, tMin: -3 }, 2).tMin).toBe(-3)
  })

  it('returns the grid unchanged for a bin of 1', () => {
    expect(binColumns(grid, 1)).toBe(grid)
  })
})

describe('shadePartial', () => {
  it('leaves fully covered pixels alone and greys partly covered ones', () => {
    const rgba = Uint8ClampedArray.from([0, 0, 0, 255, 0, 0, 0, 255])
    const out = shadePartial(rgba, Float32Array.from([1, 0.5]))
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 255])
    expect(Array.from(out.slice(4, 8))).toEqual([64, 64, 64, 255])
    expect(Array.from(rgba.slice(4, 8))).toEqual([0, 0, 0, 255]) // input untouched
  })

  it('paints pixels with no coverage plain mid grey', () => {
    const out = shadePartial(Uint8ClampedArray.from([200, 10, 90, 255]), Float32Array.from([0]))
    expect(Array.from(out)).toEqual([128, 128, 128, 255])
  })
})

describe('centreWindow', () => {
  // two rows of five columns; row 1 peaks at column 1
  const grid = {
    rows: 2, cols: 5, dms: [10, 5], tMin: -2,
    values: Float32Array.from([1, 2, 3, 4, 5, 0, 9, 1, 2, 3]),
    coverage: Float32Array.from([1, 1, 1, 1, 0.5, 1, 1, 1, 1, 1]),
  }

  it('pads symmetrically about the peak so it lands on the centre column', () => {
    const w = centreWindow(grid, 1)
    // the far edge is 3 columns from the peak, so the window is 7 wide with 2 columns of padding
    expect(w.cols).toBe(7)
    expect(w.tMin).toBe(-3)
    expect(Array.from(w.values)).toEqual([0, 0, 1, 2, 3, 4, 5, 0, 0, 0, 9, 1, 2, 3])
    expect(Array.from(w.coverage)).toEqual([0, 0, 1, 1, 1, 1, 0.5, 0, 0, 1, 1, 1, 1, 1])
    expect(w.values[1 * w.cols + 3]).toBe(9)
    expect(w.dms).toEqual([10, 5])
    expect(w.rows).toBe(2)
  })

  it('pads on the right when the peak is near the end', () => {
    const w = centreWindow({ ...grid, values: Float32Array.from([0, 0, 0, 0, 0, 1, 2, 3, 9, 4]) }, 1)
    expect(w.cols).toBe(7)
    expect(Array.from(w.values.slice(7))).toEqual([1, 2, 3, 9, 4, 0, 0])
    expect(Array.from(w.coverage.slice(7))).toEqual([1, 1, 1, 1, 1, 0, 0])
    expect(w.tMin).toBe(-3)
  })
})
