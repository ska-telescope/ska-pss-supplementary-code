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
// comparable. Output time t is the arrival at the top of the band, in samples from the
// start of the payload. It runs from tMin = -(largest delay) so that, at trial DMs above
// the pulse's own, the part of the sweep that lands before the payload starts is kept.
// Channel c counts at time t only while t + delay is inside the payload.
export function bowtie(samples, header, nsamples, dms) {
  const { nchans } = header
  const freqs = channelFrequencies(header)
  const x = normalisedChannels(samples, nchans, nsamples)
  const allDelays = dms.map(dm => delaySamples(freqs, dm, header.tsamp))
  let maxDelay = 0
  for (const delays of allDelays) for (const d of delays) maxDelay = Math.max(maxDelay, d)
  const rows = dms.length
  const cols = nsamples + maxDelay
  const values = new Float32Array(rows * cols)
  const coverage = new Float32Array(rows * cols)
  // change in channels used at each column: +1 where a channel's window opens, -1 after
  const steps = new Int32Array(cols + 1)
  for (let r = 0; r < rows; r++) {
    const delays = allDelays[r]
    const row = r * cols
    steps.fill(0)
    // channel c covers output times -d to nsamples - 1 - d, a contiguous run of columns
    // starting at maxDelay - d, so its whole slice adds in one pass
    for (let c = 0; c < nchans; c++) {
      const start = maxDelay - delays[c]
      steps[start]++
      steps[start + nsamples]--
      const dst = row + start
      const src = c * nsamples
      for (let k = 0; k < nsamples; k++) values[dst + k] += x[src + k]
    }
    let used = 0
    for (let j = 0; j < cols; j++) {
      used += steps[j]
      values[row + j] = used ? values[row + j] / Math.sqrt(used) : 0
      coverage[row + j] = used / nchans
    }
  }
  return { rows, cols, values, coverage, dms, tMin: -maxDelay }
}

// Crop or pad the grid to a window centred on the brightest column of the given row (the
// candidate's DM), half width the larger distance from that column to either edge.
// Padding has value 0 and coverage 0. tMin becomes the time of column 0 relative to the
// peak, in samples, so the peak is at time 0 on the centre column.
export function centreWindow(grid, row) {
  let peak = 0
  const base = row * grid.cols
  for (let j = 1; j < grid.cols; j++) if (grid.values[base + j] > grid.values[base + peak]) peak = j
  const half = Math.max(peak, grid.cols - 1 - peak)
  const cols = 2 * half + 1
  const shift = half - peak // new column = old column + shift
  const values = new Float32Array(grid.rows * cols)
  const coverage = new Float32Array(grid.rows * cols)
  for (let r = 0; r < grid.rows; r++) {
    values.set(grid.values.subarray(r * grid.cols, (r + 1) * grid.cols), r * cols + shift)
    coverage.set(grid.coverage.subarray(r * grid.cols, (r + 1) * grid.cols), r * cols + shift)
  }
  return { ...grid, cols, values, coverage, tMin: -half }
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
  return { ...grid, cols, values, coverage }
}

// Mix partly covered pixels half way to mid grey, so DMs and times where only part of the
// band was inside the payload stand out. Uncovered pixels are plain mid grey.
export function shadePartial(rgba, coverage) {
  const out = Uint8ClampedArray.from(rgba)
  for (let i = 0; i < coverage.length; i++) {
    if (coverage[i] >= 1) continue
    // nothing was summed at all (padding or no channel inside the payload): plain grey
    for (let k = 0; k < 3; k++) out[4 * i + k] = coverage[i] > 0 ? (out[4 * i + k] + 128) / 2 : 128
  }
  return out
}
