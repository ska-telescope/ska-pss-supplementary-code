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

export function latestRows(candidates, limit = TABLE_LIMIT) {
  return candidates.slice(-limit).reverse()
}

const isNumber = x => typeof x === 'number' && Number.isFinite(x)

// [seconds since the earliest candidate, dm, snr, message_id] for each plottable candidate.
// Only real numbers get through: the plot's tooltip is HTML, so a string here would be markup.
export function plotPoints(candidates) {
  const usable = candidates.filter(c => isNumber(c.mjd) && isNumber(c.dm))
  if (usable.length === 0) return []
  let t0 = usable[0].mjd
  for (const c of usable) if (c.mjd < t0) t0 = c.mjd
  return usable.map(c => [(c.mjd - t0) * 86400, c.dm, isNumber(c.snr) ? c.snr : 0, c.message_id])
}
