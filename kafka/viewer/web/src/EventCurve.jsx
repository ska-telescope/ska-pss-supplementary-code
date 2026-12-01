import { useEffect, useMemo, useState } from 'react'
import { eventCurve } from './lib/streamState.js'
import { useEcharts } from './useEcharts.js'

const isNumber = x => typeof x === 'number' && Number.isFinite(x)

export default function EventCurve({ candidate, candidates, onSelect }) {
  const [el, chart] = useEcharts()
  const [windowText, setWindowText] = useState('50')
  const parsed = Number(windowText)
  // empty, zero, negative or non-finite input falls back to the default
  const windowMs = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 3_600_000) : 50
  const curve = useMemo(() => eventCurve(candidates, candidate, windowMs / 1000), [candidates, candidate, windowMs])

  // the whole DM range seen, so a peak at DM 0 (RFI) shows as clearly as a dispersed one;
  // includes the selected candidate so its marker stays on the axis after Clear
  const extent = useMemo(() => {
    let lo = isNumber(candidate.dm) ? candidate.dm : Infinity
    let hi = isNumber(candidate.dm) ? candidate.dm : -Infinity
    for (const c of candidates) if (isNumber(c.dm)) { lo = Math.min(lo, c.dm); hi = Math.max(hi, c.dm) }
    if (lo > hi) return [0, 1]
    // pad a single value so a lone point is not on the plot edge
    return lo === hi ? [lo - 1, hi + 1] : [lo, hi]
  }, [candidates, candidate.dm])

  useEffect(() => {
    chart.current.off('click')
    chart.current.on('click', 'series', p => {
      // only the curve: the selected marker's dataIndex does not index curve.points
      if (p.seriesIndex !== 0) return
      const c = curve.points[p.dataIndex]?.candidate
      if (c) onSelect(c)
    })
  }, [curve, onSelect])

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
          return `DM ${pt.dm.toFixed(2)}<br>S/N ${pt.snr.toFixed(1)}<br>width ${width}<br>${pt.merged} merged`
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
          type="number" min="1" step="10" value={windowText}
          onChange={e => setWindowText(e.target.value)}
        />{' '}
        ms <span className="muted">{curve.count} candidates in window</span>
      </label>
      <div ref={el} className="event-curve-plot" />
      <p className="hint">Highest S/N at each DM. Click a point to open that candidate.</p>
    </div>
  )
}
