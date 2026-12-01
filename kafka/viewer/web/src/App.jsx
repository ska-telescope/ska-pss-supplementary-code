import { useCallback, useState } from 'react'
import BowTie from './BowTie.jsx'
import CandidateTab from './CandidateTab.jsx'
import LiveTab from './LiveTab.jsx'
import { useCandidateStream } from './useCandidateStream.js'

export default function App() {
  const [state, dispatch] = useCandidateStream()
  const [tab, setTab] = useState('live')
  const [selected, setSelected] = useState(null)
  // kept here so sorting, filtering and paging survive a trip to the Candidate tab
  const [view, setView] = useState({ sortKey: 'seq', sortDir: 'desc', page: 0, minSnr: 0, snrBin: null, dmBin: null })

  const select = useCallback(candidate => {
    setSelected(candidate)
    setTab('candidate')
  }, [])

  // Clear also drops the chosen bins, which no longer mean anything; Minimum S/N stays
  const clear = () => {
    dispatch({ type: 'clear' })
    setView(v => ({ ...v, snrBin: null, dmBin: null, page: 0 }))
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>PSS candidates</h1>
        <nav className="tabs">
          <button className={tab === 'live' ? 'active' : ''} onClick={() => setTab('live')}>
            Live
          </button>
          <button
            className={tab === 'candidate' ? 'active' : ''}
            onClick={() => setTab('candidate')}
            disabled={!selected}
          >
            Candidate
          </button>
          <button
            className={tab === 'bowtie' ? 'active' : ''}
            onClick={() => setTab('bowtie')}
            disabled={!selected}
          >
            Bow tie
          </button>
        </nav>
      </header>
      {tab === 'live' && <LiveTab state={state} view={view} onView={setView} onClear={clear} onSelect={select} />}
      {tab === 'candidate' && <CandidateTab candidate={selected} candidates={state.candidates} onSelect={select} />}
      {tab === 'bowtie' && (
        <main className="bowtie">
          {selected
            ? <><h2>Bow tie for candidate {selected.seq}</h2><BowTie key={selected.message_id} candidate={selected} /></>
            : <p>No candidate selected.</p>}
        </main>
      )}
    </div>
  )
}
