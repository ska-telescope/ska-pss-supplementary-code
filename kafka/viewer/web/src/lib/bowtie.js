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
