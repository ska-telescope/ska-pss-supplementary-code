import { useMemo } from 'react'
import CandidateTable from './CandidateTable.jsx'
import DmTimePlot from './DmTimePlot.jsx'
import PrestoPanels from './PrestoPanels.jsx'
import StatusBar from './StatusBar.jsx'
import { filterBySnr, tableView } from './lib/streamState.js'

export default function LiveTab({ state, view, onView, onClear, onSelect }) {
  // the same filtered list feeds the plot and the table
  const shown = useMemo(() => filterBySnr(state.candidates, view.minSnr), [state.candidates, view.minSnr])
  const table = useMemo(() => tableView(shown, view), [shown, view])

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
      <label className="filter">
        Minimum S/N{' '}
        <input
          type="number" min="0" step="1" value={view.minSnr || ''} placeholder="none"
          onChange={e => onView({ ...view, minSnr: Math.max(0, Number(e.target.value) || 0), page: 0 })}
        />
        {view.minSnr > 0 && <span className="muted"> showing {shown.length} of {state.candidates.length}</span>}
      </label>
      <PrestoPanels candidates={shown} minSnr={view.minSnr} />
      <DmTimePlot candidates={shown} onSelect={onSelect} />
      <p className="hint">Click a point or a row to open the candidate. Click a column heading to sort.</p>
      <div className="table-wrap">
        <CandidateTable
          view={table} sortKey={view.sortKey} sortDir={view.sortDir}
          onSort={sortBy} onPage={page => onView({ ...view, page })} onSelect={onSelect}
        />
      </div>
    </main>
  )
}
