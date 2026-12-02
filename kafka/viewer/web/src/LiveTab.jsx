import { useMemo } from 'react'
import CandidateTable from './CandidateTable.jsx'
import DmTimePlot from './DmTimePlot.jsx'
import PrestoPanels from './PrestoPanels.jsx'
import SendTimePlot from './SendTimePlot.jsx'
import StatusBar from './StatusBar.jsx'
import { filterByBins, filterBySnr, tableView } from './lib/streamState.js'

export default function LiveTab({ state, view, onView, onClear, onSelect }) {
  // the same filtered list feeds the plots and the table
  const shown = useMemo(() => filterBySnr(state.candidates, view.minSnr), [state.candidates, view.minSnr])
  // the bins narrow the plots and the table; the panels keep showing everything above Minimum S/N
  const binned = useMemo(
    () => filterByBins(shown, { snrBin: view.snrBin, dmBin: view.dmBin }),
    [shown, view.snrBin, view.dmBin],
  )
  const table = useMemo(() => tableView(binned, view), [binned, view])
  const filtered = view.minSnr > 0 || Boolean(view.snrBin) || Boolean(view.dmBin)

  const sortBy = key => onView({
    ...view,
    sortKey: key,
    // a new column starts highest first; the same column flips
    sortDir: key === view.sortKey && view.sortDir === 'desc' ? 'asc' : 'desc',
    page: 0,
  })

  return (
    <main>
      <StatusBar state={state} onClear={onClear} />
      <div className="filter-bar">
        <label className="filter">
          Minimum S/N{' '}
          <input
            type="number" min="0" step="1" value={view.minSnr || ''} placeholder="none"
            onChange={e => onView({ ...view, minSnr: Math.max(0, Number(e.target.value) || 0), page: 0 })}
          />
        </label>
        {view.snrBin && (
          <button className="chip" aria-label="Remove S/N filter" onClick={() => onView(v => ({ ...v, snrBin: null, page: 0 }))}>
            S/N {view.snrBin.x0.toFixed(1)} to {view.snrBin.x1.toFixed(1)} ×
          </button>
        )}
        {view.dmBin && (
          <button className="chip" aria-label="Remove DM filter" onClick={() => onView(v => ({ ...v, dmBin: null, page: 0 }))}>
            DM {view.dmBin.x0.toFixed(1)} to {view.dmBin.x1.toFixed(1)} ×
          </button>
        )}
        {filtered && <span className="muted">showing {binned.length} of {state.candidates.length}</span>}
        <button onClick={() => onView(v => ({ ...v, minSnr: 0, snrBin: null, dmBin: null, page: 0 }))} disabled={!filtered}>
          Reset filters
        </button>
      </div>
      <PrestoPanels candidates={shown} view={view} onView={onView} onSelect={onSelect} />
      <DmTimePlot candidates={binned} onSelect={onSelect} />
      <SendTimePlot candidates={binned} onSelect={onSelect} />
      <p className="hint">
        Click a histogram bar to filter the plots and table to it. Click a point or a row to open the
        candidate. Click a column heading to sort.
      </p>
      <div className="table-wrap">
        <CandidateTable
          view={table} sortKey={view.sortKey} sortDir={view.sortDir}
          onSort={sortBy} onPage={page => onView({ ...view, page })} onSelect={onSelect}
        />
      </div>
    </main>
  )
}
