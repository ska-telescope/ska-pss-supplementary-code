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

const isNumber = x => typeof x === 'number' && Number.isFinite(x)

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
