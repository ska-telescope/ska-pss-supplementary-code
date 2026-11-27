import { latestRows } from './lib/streamState.js'

const fmt = (v, digits) => (v == null ? '' : Number(v).toFixed(digits))

export default function CandidateTable({ candidates, onSelect }) {
  const rows = latestRows(candidates)
  return (
    <table className="candidates">
      <thead>
        <tr><th>#</th><th>MJD</th><th>node</th><th>beam</th><th>DM</th><th>width (ms)</th><th>S/N</th></tr>
      </thead>
      <tbody>
        {rows.map(c => (
          <tr key={c.seq} onClick={() => onSelect(c)}>
            <td>{c.seq}</td>
            <td>{fmt(c.mjd, 7)}</td>
            <td>{c.node_id}</td>
            <td>{c.beam_id}</td>
            <td>{fmt(c.dm, 1)}</td>
            <td>{fmt(c.width, 1)}</td>
            <td>{fmt(c.snr, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
