// Dedisperse a candidate's raw payload over a range of trial DMs into a DM (rows) by time
// (columns) image, the "bow tie". The payload can be shorter than the dispersion sweep, so
// each pixel also records the fraction of channels that were inside it.

// dispersion delay constant: ms per unit DM for frequencies in GHz. Matches cheetah
// (generators/detail/DispersedPulse.cpp uses 4.1493775933609e3 s MHz^2), so the bow tie
// lines up with the DMs cheetah reports.
const DISPERSION_MS = 4.1493775933609

// scales a median absolute deviation to the standard deviation of Gaussian noise
const MAD_TO_SIGMA = 1.4826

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
// the image) is the highest DM. With an odd number of steps (the default 129) the
// candidate's DM is exactly the middle row.
export function trialDms(candidateDm, steps = 129) {
  const top = typeof candidateDm === 'number' && candidateDm > 0 ? 2 * candidateDm : 50
  return Array.from({ length: steps }, (_, i) => top * (1 - i / (steps - 1)))
}

// Put the k-th smallest value at a[k], with nothing larger before it and nothing smaller
// after it (Hoare quickselect). Linear on average, much quicker than a full sort.
function select(a, k) {
  let lo = 0
  let hi = a.length - 1
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1]
    let i = lo
    let j = hi
    while (i <= j) {
      while (a[i] < pivot) i++
      while (a[j] > pivot) j--
      if (i <= j) {
        const tmp = a[i]
        a[i] = a[j]
        a[j] = tmp
        i++
        j--
      }
    }
    if (k <= j) hi = j
    else if (k >= i) lo = i
    else break
  }
  return a[k]
}

// Median of a typed array, reordering it in place. Even lengths average the middle pair:
// after selecting the upper one, the lower one is the largest value before it.
function median(a) {
  const m = a.length >> 1
  const upper = select(a, m)
  if (a.length % 2) return upper
  let lower = a[0]
  for (let i = 1; i < m; i++) if (a[i] > lower) lower = a[i]
  return (lower + upper) / 2
}

// Channel-major copy of the payload (x[c * nsamples + t]), each channel minus its median
// and divided by its robust spread (MAD scaled to sigma), so every channel contributes
// noise of about 1 whatever its gain. A zero MAD (a constant channel) divides by 1.
function normalisedChannels(samples, nchans, nsamples) {
  const x = new Float32Array(nchans * nsamples)
  const work = new Float32Array(nsamples)
  for (let c = 0; c < nchans; c++) {
    const base = c * nsamples
    for (let t = 0; t < nsamples; t++) x[base + t] = samples[t * nchans + c]
    work.set(x.subarray(base, base + nsamples))
    const med = median(work)
    for (let t = 0; t < nsamples; t++) work[t] = Math.abs(x[base + t] - med)
    const mad = median(work)
    const scale = mad > 0 ? 1 / (MAD_TO_SIGMA * mad) : 1
    for (let t = 0; t < nsamples; t++) x[base + t] = (x[base + t] - med) * scale
  }
  return x
}

// Sum each channel at its delay for every trial DM and output time, divided by
// sqrt(channels used) so values read as approximate S/N and partly covered pixels stay
// comparable. Time is measured from arrival at the top of the band.
export function bowtie(samples, header, nsamples, dms) {
  const { nchans } = header
  const freqs = channelFrequencies(header)
  const x = normalisedChannels(samples, nchans, nsamples)
  const rows = dms.length
  const cols = nsamples
  const values = new Float32Array(rows * cols)
  const coverage = new Float32Array(rows * cols)
  const counts = new Int32Array(nsamples)
  for (let r = 0; r < rows; r++) {
    const delays = delaySamples(freqs, dms[r], header.tsamp)
    const row = r * cols
    counts.fill(0)
    // add each channel's contiguous slice from its delay onwards; delays are never
    // negative, so a channel only ever runs off the end of the payload
    for (let c = 0; c < nchans; c++) {
      const d = delays[c]
      if (d >= nsamples) continue
      counts[d]++
      const src = c * nsamples + d
      const len = nsamples - d
      for (let k = 0; k < len; k++) values[row + k] += x[src + k]
    }
    // channels used at time t are those with delay < nsamples - t: walk t downwards and
    // add the channels whose delay has just come into range
    let used = 0
    for (let t = cols - 1; t >= 0; t--) {
      used += counts[nsamples - 1 - t]
      values[row + t] = used ? values[row + t] / Math.sqrt(used) : 0
      coverage[row + t] = used / nchans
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
