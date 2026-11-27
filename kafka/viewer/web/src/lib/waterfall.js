// Turn a candidate payload into a frequency (rows) by time (columns) image.

export function sampleCount(payloadBytes, header) {
  // the contract allows a zero length payload, but there is nothing to draw
  if (payloadBytes === 0) throw new Error('payload is empty')
  const bytesPerSpectrum = (header.nchans * header.nbits) / 8
  if (!Number.isInteger(bytesPerSpectrum) || bytesPerSpectrum <= 0) {
    throw new Error(`cannot use ${header.nchans} channels of ${header.nbits} bits`)
  }
  if (payloadBytes % bytesPerSpectrum !== 0) {
    throw new Error(
      `payload of ${payloadBytes} bytes is not a whole number of ${header.nchans}-channel spectra; ` +
      'is --filterbank the file this run used?',
    )
  }
  return payloadBytes / bytesPerSpectrum
}

export function readSamples(buffer, header) {
  if (header.nbits === 8) return new Uint8Array(buffer)
  if (header.nbits === 32) return new Float32Array(buffer)
  throw new Error(`cannot display ${header.nbits}-bit samples`)
}

// Average `chanPerRow` adjacent channels into each row; leftover channels are dropped.
export function waterfallGrid(samples, nchans, nsamples, chanPerRow) {
  const rows = Math.floor(nchans / chanPerRow)
  const values = new Float32Array(rows * nsamples)
  for (let t = 0; t < nsamples; t++) {
    const base = t * nchans // time outermost, frequency innermost
    for (let r = 0; r < rows; r++) {
      let sum = 0
      const c0 = base + r * chanPerRow
      for (let k = 0; k < chanPerRow; k++) sum += samples[c0 + k]
      values[r * nsamples + t] = sum / chanPerRow
    }
  }
  return { rows, cols: nsamples, values }
}

// viridis, sampled at five points
const STOPS = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]]

function colour(x) {
  const p = Math.min(Math.max(x, 0), 1) * (STOPS.length - 1)
  const i = Math.min(Math.floor(p), STOPS.length - 2)
  const f = p - i
  return STOPS[i].map((v, k) => v + (STOPS[i + 1][k] - v) * f)
}

function percentile(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]
}

// Scale between the 1st and 99th percentiles so a few extreme pixels do not wash out the image.
export function toRgba(grid) {
  // typed array sort is numeric, unlike Array.prototype.sort
  const sorted = Float32Array.from(grid.values).sort()
  const lo = percentile(sorted, 0.01)
  const hi = percentile(sorted, 0.99)
  const span = hi > lo ? hi - lo : 1
  const out = new Uint8ClampedArray(grid.values.length * 4)
  for (let i = 0; i < grid.values.length; i++) {
    const [r, g, b] = colour((grid.values[i] - lo) / span)
    out[4 * i] = r
    out[4 * i + 1] = g
    out[4 * i + 2] = b
    out[4 * i + 3] = 255
  }
  return out
}
