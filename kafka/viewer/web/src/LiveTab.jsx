import CandidateTable from './CandidateTable.jsx'
import DmTimePlot from './DmTimePlot.jsx'
import StatusBar from './StatusBar.jsx'

export default function LiveTab({ state, onClear, onSelect }) {
  return (
    <main>
      <StatusBar state={state} onClear={onClear} />
      <DmTimePlot candidates={state.candidates} onSelect={onSelect} />
      <p className="hint">Click a point or a row to open the candidate.</p>
      <div className="table-wrap">
        <CandidateTable candidates={state.candidates} onSelect={onSelect} />
      </div>
    </main>
  )
}
