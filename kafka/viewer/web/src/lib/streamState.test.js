import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, SNR_SCALE_MIN, TABLE_LIMIT, binOverlaps, dmHistogram, eventCurve, filterByBins, filterBySnr, histogram, initialState, plotPoints, sendTimePoints, snrDmPoints, snrHistogram, streamReducer, tableView, toggleBin } from './streamState.js'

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

describe('histogram', () => {
  it('counts values into equal bins, the top edge going in the last bin', () => {
    expect(histogram([0, 1, 2, 3, 4], 0, 4, 2)).toEqual([
      { x0: 0, x1: 2, count: 2 },
      { x0: 2, x1: 4, count: 3 },
    ])
  })

  it('ignores values outside the range', () => {
    expect(histogram([-1, 1, 5], 0, 4, 1)).toEqual([{ x0: 0, x1: 4, count: 1 }])
  })

  it('puts everything in one bin when the range is a single value', () => {
    expect(histogram([5, 5], 5, 5, 3)).toEqual([{ x0: 5, x1: 5, count: 2 }])
  })

  it('gives no bins for a reversed range', () => {
    expect(histogram([1, 2], 4, 0, 3)).toEqual([])
  })
})

describe('snrHistogram', () => {
  const list = [c(1, { snr: 8 }), c(2, { snr: 10 }), c(3, { snr: 12 }), c(4, { snr: 'x' })]

  it('runs from the lowest to the highest numeric S/N with no filter', () => {
    const h = snrHistogram(list, 0, 2)
    expect(h.map(b => [b.x0, b.x1, b.count])).toEqual([[8, 10, 1], [10, 12, 2]])
  })

  it('starts at the filter minimum when one is set', () => {
    expect(snrHistogram(list, 6, 3)[0].x0).toBe(6)
  })

  it('is empty with nothing numeric', () => {
    expect(snrHistogram([c(1, { snr: null })], 0)).toEqual([])
  })
})

describe('dmHistogram', () => {
  const list = [0, 0.5, 1, 149].map((dm, i) => c(i, { dm }))

  it('uses one bin per unit DM from the floor of the lowest DM', () => {
    const h = dmHistogram(list)
    expect(h).toHaveLength(150)
    expect(h[0]).toEqual({ x0: 0, x1: 1, count: 2 })
    expect(h[1].count).toBe(1)
    expect(h[149]).toEqual({ x0: 149, x1: 150, count: 1 })
  })

  it('widens the bins to stay within maxBins', () => {
    const h = dmHistogram(list, 50)
    expect(h).toHaveLength(50)
    expect(h[0]).toEqual({ x0: 0, x1: 3, count: 3 })
    expect(h[49]).toEqual({ x0: 147, x1: 150, count: 1 })
  })

  it('is empty with nothing numeric', () => {
    expect(dmHistogram([c(1, { dm: 'x' })])).toEqual([])
  })
})

describe('snrDmPoints', () => {
  it('gives [dm, snr, snr, id, log10 snr] with the brightest last, skipping non-numbers', () => {
    const pts = snrDmPoints([
      c(1, { dm: 10, snr: 50 }),
      c(2, { dm: 20, snr: 9 }),
      c(3, { dm: 'x', snr: 99 }),
      c(4, { dm: 30, snr: null }),
    ])
    expect(pts).toEqual([
      [20, 9, 9, 'm2', Math.log10(9)],
      [10, 50, 50, 'm1', Math.log10(50)],
    ])
  })

  it('floors the colour value at the scale minimum', () => {
    expect(snrDmPoints([c(1, { snr: 2 })])[0][4]).toBe(Math.log10(SNR_SCALE_MIN))
  })
})

describe('eventCurve', () => {
  const t0 = 61375.6
  const at = (seq, dtSeconds, extra) => c(seq, { mjd: t0 + dtSeconds / 86400, ...extra })

  it('keeps candidates within the window either side of the selected one', () => {
    const sel = at(1, 0, { dm: 100, snr: 200 })
    const list = [sel, at(2, 0.049, { dm: 90 }), at(3, -0.049, { dm: 110 }), at(4, 0.051, { dm: 50 })]
    const { points, count } = eventCurve(list, sel, 0.05)
    expect(points.map(p => p.dm)).toEqual([90, 100, 110])
    expect(count).toBe(3)
  })

  it('keeps the highest S/N per DM and counts what was merged', () => {
    const sel = at(1, 0, { dm: 100, snr: 50, width: 1 })
    const winner = at(2, 0.001, { dm: 100, snr: 80, width: 4 })
    const list = [sel, winner, at(3, 0.002, { dm: 100, snr: 60, width: 2 })]
    expect(eventCurve(list, sel, 0.05).points).toEqual([
      { dm: 100, snr: 80, width: 4, message_id: 'm2', merged: 3, candidate: winner },
    ])
  })

  it('reports a non-numeric width as null so no string reaches the tooltip', () => {
    const sel = at(1, 0, { width: 'wide' })
    expect(eventCurve([sel], sel, 0.05).points[0].width).toBeNull()
  })

  it('skips candidates without numeric mjd, dm or snr', () => {
    const sel = at(1, 0)
    const list = [sel, at(2, 0, { dm: 'x' }), at(3, 0, { snr: null }), c(4, { mjd: 'x' })]
    expect(eventCurve(list, sel, 0.05).count).toBe(1)
  })

  it('works from the others when the selected candidate is not in the list', () => {
    const sel = at(1, 0, { dm: 100 })
    const { points, count } = eventCurve([at(2, 0.01, { dm: 90 }), at(3, -0.01, { dm: 110 })], sel, 0.05)
    expect(count).toBe(2)
    expect(points.map(p => p.message_id)).toEqual(['m2', 'm3'])
  })

  it('sorts points by DM whatever the input order', () => {
    const sel = at(1, 0, { dm: 50 })
    const list = [at(2, 0, { dm: 120 }), sel, at(3, 0, { dm: 7 }), at(4, 0, { dm: 80 })]
    expect(eventCurve(list, sel, 0.05).points.map(p => p.dm)).toEqual([7, 50, 80, 120])
  })

  it('is empty when the selected candidate has no numeric mjd', () => {
    expect(eventCurve([c(1)], c(1, { mjd: null }), 0.05)).toEqual({ points: [], count: 0 })
  })
})

describe('filterByBins', () => {
  const list = [
    c(1, { snr: 8, dm: 10 }),
    c(2, { snr: 10, dm: 10 }),
    c(3, { snr: 12, dm: 20 }),
    c(4, { snr: 'x', dm: 20 }),
  ]

  it('returns the same list with no bins chosen', () => {
    expect(filterByBins(list, { snrBin: null, dmBin: null })).toBe(list)
  })

  it('keeps [x0, x1) for an open bin', () => {
    expect(filterByBins(list, { snrBin: { x0: 8, x1: 10, closed: false } }).map(x => x.seq)).toEqual([1])
  })

  it('includes the top edge for a closed (last) bin', () => {
    expect(filterByBins(list, { snrBin: { x0: 10, x1: 12, closed: true } }).map(x => x.seq)).toEqual([2, 3])
  })

  it('combines an S/N bin and a DM bin, dropping non-numbers', () => {
    const out = filterByBins(list, { snrBin: { x0: 8, x1: 12, closed: true }, dmBin: { x0: 20, x1: 21, closed: false } })
    expect(out.map(x => x.seq)).toEqual([3])
  })
})

describe('toggleBin', () => {
  const bins = [{ x0: 0, x1: 1, count: 3 }, { x0: 1, x1: 2, count: 1 }]

  it('chooses a bin, marking the last one closed', () => {
    expect(toggleBin(null, bins, 0)).toEqual({ x0: 0, x1: 1, closed: false })
    expect(toggleBin(null, bins, 1)).toEqual({ x0: 1, x1: 2, closed: true })
  })

  it('clears the choice when the same range is clicked again', () => {
    expect(toggleBin({ x0: 0, x1: 1, closed: false }, bins, 0)).toBeNull()
  })

  it('switches to a different bin', () => {
    expect(toggleBin({ x0: 0, x1: 1, closed: false }, bins, 1)).toEqual({ x0: 1, x1: 2, closed: true })
  })

  it('clears the choice when any overlapping bar is clicked, after the edges have moved', () => {
    const moved = { x0: 0.9, x1: 1.4, closed: false }
    expect(toggleBin(moved, bins, 0)).toBeNull()
    expect(toggleBin(moved, bins, 1)).toBeNull()
  })
})

describe('binOverlaps', () => {
  it('is true for bars overlapping the chosen range and false otherwise', () => {
    const chosen = { x0: 1, x1: 2, closed: false }
    expect(binOverlaps({ x0: 1.5, x1: 2.5 }, chosen)).toBe(true)
    expect(binOverlaps({ x0: 2, x1: 3 }, chosen)).toBe(false)
    expect(binOverlaps({ x0: 0, x1: 1 }, chosen)).toBe(false)
    expect(binOverlaps({ x0: 0, x1: 1 }, null)).toBe(false)
  })

  it('counts a bar starting on the top edge of a closed choice', () => {
    expect(binOverlaps({ x0: 2, x1: 3 }, { x0: 1, x1: 2, closed: true })).toBe(true)
  })

  it('lights bars for a zero-width closed choice from an all-equal histogram', () => {
    const chosen = { x0: 5, x1: 5, closed: true }
    expect(binOverlaps({ x0: 5, x1: 5 }, chosen)).toBe(true)
    expect(binOverlaps({ x0: 5, x1: 6.5 }, chosen)).toBe(true)
    expect(binOverlaps({ x0: 3.5, x1: 5 }, chosen)).toBe(false)
  })
})

describe('sendTimePoints', () => {
  // timestamp_utc is the producer's send time in Unix epoch milliseconds, as in the contract
  const T = 1_796_000_000_000
  it('gives [seconds since the first send, mjd, snr, id, log10 snr], skipping unusable ones', () => {
    const pts = sendTimePoints([
      c(1, { timestamp_utc: T + 1500, mjd: 61375.6, snr: 20 }),
      c(2, { timestamp_utc: T, mjd: 61375.5, snr: 2 }),
      c(3, { timestamp_utc: 'not a time', mjd: 61375.7 }),
      c(4, { timestamp_utc: T + 2000, mjd: 'x' }),
      c(5, { mjd: 61375.8 }),
    ])
    expect(pts).toEqual([
      [1.5, 61375.6, 20, 'm1', Math.log10(20)],
      [0, 61375.5, 2, 'm2', Math.log10(SNR_SCALE_MIN)],
    ])
  })

  it('plots a non-numeric snr as 0', () => {
    expect(sendTimePoints([c(1, { timestamp_utc: T, snr: null })])[0][2]).toBe(0)
  })

  it('is empty with nothing usable', () => {
    expect(sendTimePoints([c(1)])).toEqual([])
  })
})
