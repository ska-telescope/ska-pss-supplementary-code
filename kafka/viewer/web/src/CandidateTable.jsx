import { withUnit } from './lib/units.js'

const fmt = (v, digits) => (v == null ? '' : Number(v).toFixed(digits))

const COLUMNS = [
  { key: 'seq', label: '#' },
  { key: 'mjd', label: 'MJD', render: c => fmt(c.mjd, 7) },
  { key: 'node_id', label: 'node' },
  { key: 'beam_id', label: 'beam' },
  { key: 'dm', label: 'DM', render: c => fmt(c.dm, 1) },
  { key: 'width', label: 'width', render: c => fmt(c.width, 1) },
  { key: 'snr', label: 'S/N', render: c => fmt(c.snr, 1) },
]

// view is the output of tableView; clicking a header sorts by it, clicking again reverses
export default function CandidateTable({ view, sortKey, sortDir, onSort, onPage, onSelect }) {
  const { rows, page, pages, total } = view
  return (
    <>
      <table className="candidates">
        <thead>
          <tr>
            {COLUMNS.map(col => (
              <th key={col.key} aria-sort={col.key === sortKey ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button className="sort" onClick={() => onSort(col.key)}>
                  {withUnit(col.label, col.key)}
                  {col.key === sortKey && <span className="arrow">{sortDir === 'asc' ? ' ▲' : ' ▼'}</span>}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(c => (
            <tr key={c.seq} onClick={() => onSelect(c)}>
              {COLUMNS.map(col => <td key={col.key}>{col.render ? col.render(c) : c[col.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pager">
        <button onClick={() => onPage(0)} disabled={page === 0}>« First</button>
        <button onClick={() => onPage(page - 1)} disabled={page === 0}>‹ Prev</button>
        <span>page {page + 1} of {pages} ({total} candidates)</span>
        <button onClick={() => onPage(page + 1)} disabled={page >= pages - 1}>Next ›</button>
        <button onClick={() => onPage(pages - 1)} disabled={page >= pages - 1}>Last »</button>
      </div>
    </>
  )
}
