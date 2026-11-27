import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, SNR_SCALE_MIN, TABLE_LIMIT, filterBySnr, initialState, plotPoints, streamReducer, tableView } from './streamState.js'

const c = (seq, extra = {}) => ({ seq, message_id: `m${seq}`, mjd: 61371.6, dm: 100, snr: 10, ...extra })
const counters = { received: 1 }

describe('streamReducer', () => {
  it('replaces candidates on snapshot and marks connected', () => {
    const s = streamReducer(initialState, { type: 'snapshot', candidates: [c(1), c(2)], counters })
    expect(s.candidates.map(x => x.seq)).toEqual([1, 2])
    expect(s.connection).toBe('connected')
    expect(s.counters).toBe(counters)
  })

  it('appends batches and adds up dropped', () => {
    let s = streamReducer(initialState, { type: 'snapshot', candidates: [c(1)], counters })
    s = streamReducer(s, { type: 'batch', candidates: [c(2)], dropped: 3, counters })
    s = streamReducer(s, { type: 'batch', candidates: [c(3)], dropped: 1, counters })
    expect(s.candidates.map(x => x.seq)).toEqual([1, 2, 3])
    expect(s.dropped).toBe(4)
  })

  it('keeps the same candidates array for an empty batch', () => {
    const s = streamReducer(initialState, { type: 'snapshot', candidates: [c(1)], counters })
    const t = streamReducer(s, { type: 'batch', candidates: [], dropped: 0, counters: { received: 2 } })
    expect(t.candidates).toBe(s.candidates)
    expect(t.counters.received).toBe(2)
  })

  it('caps history', () => {
    const many = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => c(i + 1))
    const s = streamReducer(initialState, { type: 'snapshot', candidates: many, counters })
    expect(s.candidates.length).toBe(HISTORY_LIMIT)
    expect(s.candidates[0].seq).toBe(6)
  })

  it('clear empties the view and a later snapshot does not bring cleared ones back', () => {
    let s = streamReducer(initialState, { type: 'snapshot', candidates: [c(1), c(2)], counters })
    s = streamReducer(s, { type: 'batch', candidates: [], dropped: 2, counters })
    s = streamReducer(s, { type: 'clear' })
    expect(s.candidates).toEqual([])
    expect(s.dropped).toBe(0)
    s = streamReducer(s, { type: 'snapshot', candidates: [c(1), c(2), c(3)], counters })
    expect(s.candidates.map(x => x.seq)).toEqual([3])
  })

  it('after a clear, a snapshot from a restarted server shows all its candidates', () => {
    let s = streamReducer(initialState, { type: 'snapshot', candidates: [c(4999), c(5000)], counters })
    s = streamReducer(s, { type: 'clear' })
    expect(s.clearedAtSeq).toBe(5000)
    s = streamReducer(s, { type: 'snapshot', candidates: [c(1), c(2), c(3)], counters })
    expect(s.candidates.map(x => x.seq)).toEqual([1, 2, 3])
    expect(s.clearedAtSeq).toBe(0)
  })

  it('records connection changes', () => {
    expect(streamReducer(initialState, { type: 'connection', status: 'reconnecting' }).connection)
      .toBe('reconnecting')
  })
})

describe('filterBySnr', () => {
  it('keeps everything with no minimum', () => {
    const all = [c(1, { snr: 2 }), c(2, { snr: null })]
    expect(filterBySnr(all, 0)).toBe(all)
  })
  it('keeps only numeric S/N at or above the minimum', () => {
    const all = [c(1, { snr: 8 }), c(2, { snr: 20 }), c(3, { snr: null }), c(4, { snr: '30' })]
    expect(filterBySnr(all, 20).map(x => x.seq)).toEqual([2])
  })
})

describe('tableView', () => {
  const many = Array.from({ length: 250 }, (_, i) => c(i + 1, { snr: (i * 7) % 50, dm: i % 10 }))

  it('defaults to newest first, one page of TABLE_LIMIT rows', () => {
    const v = tableView(many)
    expect(v.rows.length).toBe(TABLE_LIMIT)
    expect(v.rows[0].seq).toBe(250)
    expect(v.rows[TABLE_LIMIT - 1].seq).toBe(51)
    expect([v.page, v.pages, v.total]).toEqual([0, 2, 250])
  })

  it('pages through the rest', () => {
    const v = tableView(many, { page: 1 })
    expect(v.rows.map(x => x.seq)).toEqual(Array.from({ length: 50 }, (_, i) => 50 - i))
  })

  it('clamps the page to the last one', () => {
    const v = tableView(many, { page: 9 })
    expect(v.page).toBe(1)
    expect(v.rows[0].seq).toBe(50)
  })

  it('sorts by any column, either way, ties by newest first', () => {
    const rows = [c(1, { snr: 9 }), c(2, { snr: 261 }), c(3, { snr: 9 }), c(4, { snr: 40 })]
    expect(tableView(rows, { sortKey: 'snr', sortDir: 'desc' }).rows.map(x => x.seq)).toEqual([2, 4, 3, 1])
    expect(tableView(rows, { sortKey: 'snr', sortDir: 'asc' }).rows.map(x => x.seq)).toEqual([3, 1, 4, 2])
  })

  it('sorts text columns as text and puts missing values last either way', () => {
    const rows = [c(1, { beam_id: '10' }), c(2, { beam_id: null }), c(3, { beam_id: '9' })]
    expect(tableView(rows, { sortKey: 'beam_id', sortDir: 'asc' }).rows.map(x => x.seq)).toEqual([1, 3, 2])
    expect(tableView(rows, { sortKey: 'beam_id', sortDir: 'desc' }).rows.map(x => x.seq)).toEqual([3, 1, 2])
  })

  it('does not reorder the candidates it was given', () => {
    const rows = [c(1, { snr: 1 }), c(2, { snr: 2 })]
    tableView(rows, { sortKey: 'snr', sortDir: 'desc' })
    expect(rows.map(x => x.seq)).toEqual([1, 2])
  })

  it('copes with nothing', () => {
    expect(tableView([])).toEqual({ rows: [], page: 0, pages: 1, total: 0 })
  })
})

describe('plotPoints', () => {
  it('adds log10 S/N for the colour scale, floored at the scale minimum', () => {
    const pts = plotPoints([c(1, { snr: 100 }), c(2, { snr: 2 }), c(3, { snr: null })])
    expect(pts[0][4]).toBeCloseTo(2, 6)
    expect(pts[1][4]).toBeCloseTo(Math.log10(SNR_SCALE_MIN), 6)
    expect(pts[2][4]).toBeCloseTo(Math.log10(SNR_SCALE_MIN), 6)
  })

  it('gives seconds since the earliest candidate, dm, snr, id and skips incomplete ones', () => {
    const pts = plotPoints([
      c(1, { mjd: 61371.6 + 1 / 86400 }),
      c(2, { mjd: 61371.6 }),
      c(3, { dm: null }),
    ])
    expect(pts.length).toBe(2)
    expect(pts[0][0]).toBeCloseTo(1, 3)
    expect(pts[1].slice(0, 4)).toEqual([0, 100, 10, 'm2'])
  })

  it('skips candidates whose dm is not a number, so no string reaches the tooltip', () => {
    expect(plotPoints([c(1, { dm: '<img src=x onerror=alert(1)>' }), c(2)]).map(p => p[3])).toEqual(['m2'])
  })

  it('skips candidates whose mjd is not a number', () => {
    expect(plotPoints([c(1, { mjd: true }), c(2)]).map(p => p[3])).toEqual(['m2'])
  })

  it('plots a non-numeric snr as 0', () => {
    expect(plotPoints([c(1, { snr: '9' })])[0][2]).toBe(0)
  })

  it('is empty with nothing to plot', () => {
    expect(plotPoints([])).toEqual([])
  })
})
