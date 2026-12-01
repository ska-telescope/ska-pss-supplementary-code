// Dedisperse a candidate's raw payload over a range of trial DMs into a DM (rows) by time
// (columns) image, the "bow tie". The payload can be shorter than the dispersion sweep, so
// each pixel also records the fraction of channels that were inside it.

// dispersion delay constant: ms per unit DM for frequencies in GHz
const DISPERSION_MS = 4.148808

export function channelFrequencies(header) {
  return Float64Array.from({ length: header.nchans }, (_, c) => header.fch1 + c * header.foff)
}

// Delay of each channel behind the highest frequency, in whole samples.
export function delaySamples(freqsMhz, dm, tsampS) {
  let topMhz = -Infinity
  for (const f of freqsMhz) topMhz = Math.max(topMhz, f)
  const topGhz = topMhz / 1000
  const tsampMs = tsampS * 1000
  return Int32Array.from(freqsMhz, f => {
    const ghz = f / 1000
    return Math.round((DISPERSION_MS * dm * (1 / (ghz * ghz) - 1 / (topGhz * topGhz))) / tsampMs)
  })
}

// Trial DMs from twice the candidate's DM down to 0, highest first so row 0 (the top of
// the image) is the highest DM. The candidate's DM lands on the middle row.
export function trialDms(candidateDm, steps = 128) {
  const top = typeof candidateDm === 'number' && candidateDm > 0 ? 2 * candidateDm : 50
  return Array.from({ length: steps }, (_, i) => top * (1 - i / (steps - 1)))
}

function channelMedians(samples, nchans, nsamples) {
  const medians = new Float32Array(nchans)
  const column = new Float32Array(nsamples)
  for (let c = 0; c < nchans; c++) {
    for (let t = 0; t < nsamples; t++) column[t] = samples[t * nchans + c]
    column.sort()
    medians[c] = column[Math.floor(nsamples / 2)]
  }
  return medians
}

// Sum each channel at its delay for every trial DM and output time, divided by
// sqrt(channels used) so partly covered pixels are comparable in S/N terms.
// Time is measured from arrival at the top of the band.
export function bowtie(samples, header, nsamples, dms) {
  const { nchans } = header
  const freqs = channelFrequencies(header)
  const medians = channelMedians(samples, nchans, nsamples)
  const rows = dms.length
  const cols = nsamples
  const values = new Float32Array(rows * cols)
  const coverage = new Float32Array(rows * cols)
  for (let r = 0; r < rows; r++) {
    const delays = delaySamples(freqs, dms[r], header.tsamp)
    for (let t = 0; t < cols; t++) {
      let sum = 0
      let used = 0
      for (let c = 0; c < nchans; c++) {
        const s = t + delays[c] // delays are never negative, so only the end can be passed
        if (s >= nsamples) continue
        sum += samples[s * nchans + c] - medians[c]
        used++
      }
      values[r * cols + t] = used ? sum / Math.sqrt(used) : 0
      coverage[r * cols + t] = used / nchans
    }
  }
  return { rows, cols, values, coverage, dms }
}

// Average n adjacent time columns, to smooth across the pulse width. Coverage keeps the
// lowest of the columns merged, so shading never hides a gap. Leftover columns are dropped.
export function binColumns(grid, n) {
  if (n <= 1) return grid
  const cols = Math.floor(grid.cols / n)
  const values = new Float32Array(grid.rows * cols)
  const coverage = new Float32Array(grid.rows * cols)
  for (let r = 0; r < grid.rows; r++) {
    for (let t = 0; t < cols; t++) {
      let sum = 0
      let low = 1
      for (let k = 0; k < n; k++) {
        const i = r * grid.cols + t * n + k
        sum += grid.values[i]
        low = Math.min(low, grid.coverage[i])
      }
      values[r * cols + t] = sum / n
      coverage[r * cols + t] = low
    }
  }
  return { rows: grid.rows, cols, values, coverage, dms: grid.dms }
}

// Mix partly covered pixels half way to mid grey, so DMs and times where only part of the
// band was inside the payload stand out.
export function shadePartial(rgba, coverage) {
  const out = Uint8ClampedArray.from(rgba)
  for (let i = 0; i < coverage.length; i++) {
    if (coverage[i] >= 1) continue
    for (let k = 0; k < 3; k++) out[4 * i + k] = (out[4 * i + k] + 128) / 2
  }
  return out
}
