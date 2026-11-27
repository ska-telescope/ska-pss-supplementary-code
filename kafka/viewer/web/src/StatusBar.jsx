function connectionText(connection, counters) {
  if (connection !== 'connected') return connection
  if (counters?.broker_error) return `broker: ${counters.broker_error}`
  return 'connected'
}

export default function StatusBar({ state, onClear }) {
  const { counters, connection, dropped } = state
  const status = connectionText(connection, counters)
  return (
    <div className="statusbar">
      <span className={status === 'connected' ? 'ok' : 'warn'}>{status}</span>
      <span>received {counters?.received ?? 0}</span>
      <span>{counters?.rate_per_s ?? 0}/s</span>
      <span className={counters?.invalid ? 'warn' : ''}>invalid {counters?.invalid ?? 0}</span>
      {dropped > 0 && <span className="warn">{dropped} dropped from view</span>}
      <span>waterfalls held {counters?.payloads_held ?? 0}</span>
      {counters?.last_error && <span className="warn" title={counters.last_error}>last error: {counters.last_error}</span>}
      <button onClick={onClear}>Clear</button>
    </div>
  )
}
