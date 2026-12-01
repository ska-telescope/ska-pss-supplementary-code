import { useEffect, useMemo, useState } from 'react'
import { eventCurve } from './lib/streamState.js'
import { useEcharts } from './useEcharts.js'

const isNumber = x => typeof x === 'number' && Number.isFinite(x)

export default function EventCurve({ candidate, candidates, onSelect }) {
  const [el, chart] = useEcharts()
  const [windowMs, setWindowMs] = useState(50)
  const curve = useMemo(() => eventCurve(candidates, candidate, windowMs / 1000), [candidates, candidate, windowMs])

  // the whole DM range seen, so a peak at DM 0 (RFI) shows as clearly as a dispersed one
  const extent = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    for (const c of candidates) if (isNumber(c.dm)) { lo = Math.min(lo, c.dm); hi = Math.max(hi, c.dm) }
    return lo <= hi ? [lo, hi] : [0, 1]
  }, [candidates])

  const byId = useMemo(() => new Map(candidates.map(c => [c.message_id, c])), [candidates])

  useEffect(() => {
    chart.current.off('click')
    chart.current.on('click', 'series', p => {
      // only the curve: the selected marker's dataIndex does not index curve.points
      if (p.seriesIndex !== 0) return
      const c = byId.get(curve.points[p.dataIndex]?.message_id)
      if (c) onSelect(c)
    })
  }, [byId, curve, onSelect])

  useEffect(() => {
    const selectedPoint = isNumber(candidate.dm) && isNumber(candidate.snr) ? [[candidate.dm, candidate.snr]] : []
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 60, right: 20, top: 16, bottom: 44 },
      xAxis: { type: 'value', name: 'DM (pc cm⁻³)', nameLocation: 'middle', nameGap: 28, min: extent[0], max: extent[1] },
      yAxis: { type: 'value', name: 'S/N', nameLocation: 'middle', nameGap: 40, scale: true },
      tooltip: {
        trigger: 'item',
        formatter: p => {
          if (p.seriesIndex !== 0) return 'selected candidate'
          const pt = curve.points[p.dataIndex]
          const width = pt.width == null ? 'unknown' : `${pt.width} ms`
          return `DM ${pt.dm}<br>S/N ${pt.snr.toFixed(1)}<br>width ${width}<br>${pt.merged} merged`
        },
      },
      series: [
        { type: 'line', symbolSize: 5, data: curve.points.map(p => [p.dm, p.snr]) },
        { type: 'scatter', symbolSize: 12, itemStyle: { color: '#ff5a5f' }, data: selectedPoint, z: 3 },
      ],
    })
  }, [curve, extent, candidate])

  return (
    <div className="event-curve">
      <label className="filter">
        Window ±{' '}
        <input
          type="number" min="1" step="10" value={windowMs}
          onChange={e => setWindowMs(Math.max(1, Number(e.target.value) || 1))}
        />{' '}
        ms <span className="muted">{curve.count} candidates in window</span>
      </label>
      <div ref={el} className="event-curve-plot" />
      <p className="hint">Highest S/N at each DM. Click a point to open that candidate.</p>
    </div>
  )
}
