// State for the live view, driven by WebSocket messages ({type: 'snapshot'|'batch', ...})
// plus local 'clear' and 'connection' actions.

export const HISTORY_LIMIT = 20000
export const TABLE_LIMIT = 200

export const initialState = {
  candidates: [],
  counters: null,
  dropped: 0,
  clearedAtSeq: 0,
  connection: 'connecting',
}

function cap(list) {
  return list.length > HISTORY_LIMIT ? list.slice(list.length - HISTORY_LIMIT) : list
}

export function streamReducer(state, action) {
  switch (action.type) {
    case 'snapshot': {
      const newest = action.candidates.length
        ? action.candidates[action.candidates.length - 1].seq
        : null
      // a newest seq below the clear marker means the server restarted and its seq began again at 1,
      // so the marker no longer applies
      const clearedAtSeq = newest != null && newest < state.clearedAtSeq ? 0 : state.clearedAtSeq
      return {
        ...state,
        // after a Clear, a reconnect's snapshot must not bring back what was cleared
        candidates: cap(action.candidates.filter(c => c.seq > clearedAtSeq)),
        counters: action.counters,
        clearedAtSeq,
        connection: 'connected',
      }
    }
    case 'batch':
      if (action.candidates.length === 0 && !action.dropped) {
        // keep the same array so the plot does not redraw for a counters-only update
        return { ...state, counters: action.counters }
      }
      return {
        ...state,
        candidates: cap(state.candidates.concat(action.candidates)),
        counters: action.counters,
        dropped: state.dropped + (action.dropped || 0),
      }
    case 'clear': {
      const last = state.candidates.length
        ? state.candidates[state.candidates.length - 1].seq
        : state.clearedAtSeq
      return { ...state, candidates: [], dropped: 0, clearedAtSeq: last }
    }
    case 'connection':
      return { ...state, connection: action.status }
    default:
      return state
  }
}

// a real number: not a string, null, NaN or an infinity
export const isNumber = x => typeof x === 'number' && Number.isFinite(x)

// Candidates with a numeric S/N at or above minSnr; everything when minSnr is 0.
export function filterBySnr(candidates, minSnr) {
  if (!minSnr) return candidates
  return candidates.filter(c => isNumber(c.snr) && c.snr >= minSnr)
}

function compareValues(a, b) {
  if (isNumber(a) && isNumber(b)) return a - b
  return String(a).localeCompare(String(b))
}

// One page of the table: sorted by any column (missing values last, ties newest first),
// with the page number clamped so a shrinking list never leaves an empty page.
export function tableView(candidates, { sortKey = 'seq', sortDir = 'desc', page = 0, pageSize = TABLE_LIMIT } = {}) {
  const sign = sortDir === 'asc' ? 1 : -1
  const sorted = candidates.slice().sort((x, y) => {
    const a = x[sortKey]
    const b = y[sortKey]
    const aMissing = a == null || a === ''
    const bMissing = b == null || b === ''
    if (aMissing !== bMissing) return aMissing ? 1 : -1
    const order = aMissing ? 0 : sign * compareValues(a, b)
    return order || y.seq - x.seq
  })
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const current = Math.min(Math.max(page, 0), pages - 1)
  return {
    rows: sorted.slice(current * pageSize, (current + 1) * pageSize),
    page: current,
    pages,
    total: sorted.length,
  }
}

// The plot colours by log S/N over a fixed range: candidate S/N runs from the detection
// threshold to hundreds, and a linear scale can only show one end of that.
export const SNR_SCALE_MIN = 6
export const SNR_SCALE_MAX = 300

// viridis without its darkest stop, so faint candidates still show on a dark background
export const VIRIDIS = ['#3b528b', '#21918c', '#5ec962', '#fde725']

// a chosen histogram bin or the selected candidate; matches --highlight in styles.css
export const HIGHLIGHT = '#ff5a5f'

// The scatter plots share one point layout, [x, y, snr, message_id, log10 snr], so the
// click hook finds the message_id at value[3] and the colour scale reads value[4].

// [seconds since the earliest candidate, dm, snr, message_id, log10 snr for the colour scale]
// for each plottable candidate. Only real numbers get through: the plot's tooltip is HTML,
// so a string here would be markup.
export function plotPoints(candidates) {
  const usable = candidates.filter(c => isNumber(c.mjd) && isNumber(c.dm))
  if (usable.length === 0) return []
  let t0 = usable[0].mjd
  for (const c of usable) if (c.mjd < t0) t0 = c.mjd
  return usable.map(c => {
    const snr = isNumber(c.snr) ? c.snr : 0
    return [(c.mjd - t0) * 86400, c.dm, snr, c.message_id, Math.log10(Math.max(snr, SNR_SCALE_MIN))]
  })
}

// Equal-width bins over [lo, hi]; a value equal to hi goes in the last bin, values outside
// the range are left out. A zero-width range gives a single bin; a reversed or NaN range
// gives no bins.
export function histogram(values, lo, hi, nbins) {
  if (!(hi >= lo)) return []
  if (hi === lo) return [{ x0: lo, x1: hi, count: values.filter(v => v === lo).length }]
  const width = (hi - lo) / nbins
  const bins = Array.from({ length: nbins }, (_, i) => ({ x0: lo + i * width, x1: lo + (i + 1) * width, count: 0 }))
  for (const v of values) {
    if (v < lo || v > hi) continue
    bins[Math.min(nbins - 1, Math.floor((v - lo) / width))].count++
  }
  return bins
}

function numbers(candidates, key) {
  return candidates.map(c => c[key]).filter(isNumber)
}

// [min, max] of a non-empty list of numbers, without spreading it into Math.min and Math.max
function extent(values) {
  let min = values[0]
  let max = values[0]
  for (const v of values) {
    if (v < min) min = v
    if (v > max) max = v
  }
  return [min, max]
}

// For the Live tab's number against S/N panel: from the filter minimum (or the lowest S/N
// held, with no filter) to the highest.
export function snrHistogram(candidates, minSnr, nbins = 40) {
  const snrs = numbers(candidates, 'snr')
  if (snrs.length === 0) return []
  const [min, hi] = extent(snrs)
  const lo = minSnr > 0 ? minSnr : min
  return histogram(snrs, lo, hi, nbins)
}

// For the Live tab's number against DM panel: one bin per unit DM, matching cheetah's DM
// step, widened only when the range would need more than maxBins.
export function dmHistogram(candidates, maxBins = 200) {
  const dms = numbers(candidates, 'dm')
  if (dms.length === 0) return []
  const [min, max] = extent(dms)
  const lo = Math.floor(min)
  const span = Math.floor(max) + 1 - lo
  const width = Math.max(1, Math.ceil(span / maxBins))
  const nbins = Math.ceil(span / width)
  return histogram(dms, lo, lo + nbins * width, nbins)
}

// [dm, snr, snr, message_id, log10 snr for the colour scale] for the S/N against DM panel
// (the shared scatter layout), faintest first so the brightest are drawn on top.
export function snrDmPoints(candidates) {
  return candidates
    .filter(c => isNumber(c.dm) && isNumber(c.snr))
    .sort((a, b) => a.snr - b.snr)
    .map(c => [c.dm, c.snr, c.snr, c.message_id, Math.log10(Math.max(c.snr, SNR_SCALE_MIN))])
}

// The selected candidate's event as one S/N against DM curve: every candidate within
// windowS seconds of it (ignoring any S/N filter, so the faint wings show), keeping the
// highest S/N at each DM, with that candidate on the point. count is how many candidates
// fell in the window.
export function eventCurve(candidates, selected, windowS) {
  if (!isNumber(selected?.mjd)) return { points: [], count: 0 }
  const half = windowS / 86400
  const best = new Map()
  let count = 0
  for (const c of candidates) {
    if (!isNumber(c.mjd) || !isNumber(c.dm) || !isNumber(c.snr)) continue
    if (Math.abs(c.mjd - selected.mjd) > half) continue
    count++
    const width = isNumber(c.width) ? c.width : null
    const prev = best.get(c.dm)
    if (!prev) {
      best.set(c.dm, { dm: c.dm, snr: c.snr, width, message_id: c.message_id, merged: 1, candidate: c })
    } else {
      prev.merged++
      if (c.snr > prev.snr) Object.assign(prev, { snr: c.snr, width, message_id: c.message_id, candidate: c })
    }
  }
  return { points: [...best.values()].sort((a, b) => a.dm - b.dm), count }
}

function inBin(value, bin) {
  if (!isNumber(value)) return false
  return value >= bin.x0 && (value < bin.x1 || (bin.closed && value === bin.x1))
}

// Candidates inside the chosen S/N and DM bins (either may be null). The same list comes
// back when neither is chosen, so memoised views do not recompute.
export function filterByBins(candidates, { snrBin, dmBin }) {
  if (!snrBin && !dmBin) return candidates
  return candidates.filter(c => (!snrBin || inBin(c.snr, snrBin)) && (!dmBin || inBin(c.dm, dmBin)))
}

// The new choice after clicking bar `index`: that bar's range (its top edge included if it
// is the last bar), or null if the bar overlaps the current choice. Bin edges move as
// candidates arrive, so clicking a highlighted bar clears the choice even when its range no
// longer matches exactly.
export function toggleBin(current, bins, index) {
  const b = bins[index]
  if (binOverlaps(b, current)) return null
  return { x0: b.x0, x1: b.x1, closed: index === bins.length - 1 }
}

// Whether a bar overlaps the chosen range, for highlighting it. A closed choice includes its
// top edge, so a bar starting there overlaps. A bar starting where the choice starts always
// overlaps, which covers the zero-width bar of an all-equal histogram.
export function binOverlaps(bar, chosen) {
  if (!chosen) return false
  const belowTop = bar.x0 < chosen.x1 || (chosen.closed && bar.x0 === chosen.x1)
  const aboveBottom = bar.x1 > chosen.x0 || bar.x0 === chosen.x0
  return belowTop && aboveBottom
}

// [seconds since the earliest send, mjd, snr, message_id, log10 snr for the colour scale]
// for each candidate with a numeric timestamp_utc (Unix epoch milliseconds, per the contract)
// and a numeric mjd. Send time comes from the producer, so it is meaningful even when the
// viewer replays the topic all at once.
export function sendTimePoints(candidates) {
  const usable = []
  let t0 = Infinity
  for (const c of candidates) {
    if (!isNumber(c.timestamp_utc) || !isNumber(c.mjd)) continue
    usable.push(c)
    if (c.timestamp_utc < t0) t0 = c.timestamp_utc
  }
  return usable.map(c => {
    const snr = isNumber(c.snr) ? c.snr : 0
    return [(c.timestamp_utc - t0) / 1000, c.mjd, snr, c.message_id, Math.log10(Math.max(snr, SNR_SCALE_MIN))]
  })
}
