import * as echarts from 'echarts'
import { useEffect, useMemo, useRef } from 'react'
import { plotPoints } from './lib/streamState.js'

const VIRIDIS = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725']

export default function DmTimePlot({ candidates, onSelect }) {
  const el = useRef(null)
  const chart = useRef(null)
  const points = useMemo(() => plotPoints(candidates), [candidates])
  const byId = useMemo(() => new Map(candidates.map(c => [c.message_id, c])), [candidates])

  useEffect(() => {
    chart.current = echarts.init(el.current)
    const resize = () => chart.current.resize()
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      chart.current.dispose()
    }
  }, [])

  useEffect(() => {
    chart.current.off('click')
    chart.current.on('click', p => {
      const c = byId.get(p.value[3]) // value[3] is the message_id
      if (c) onSelect(c)
    })
  }, [byId, onSelect])

  useEffect(() => {
    let maxSnr = 1
    for (const p of points) if (p[2] > maxSnr) maxSnr = p[2]
    chart.current.setOption({
      animation: false,
      grid: { left: 70, right: 90, top: 20, bottom: 55 },
      xAxis: { type: 'value', name: 'time since first candidate (s)', nameLocation: 'middle', nameGap: 32, scale: true },
      yAxis: { type: 'value', name: 'DM (pc cm⁻³)', nameLocation: 'middle', nameGap: 50 },
      tooltip: {
        // the formatter's output is HTML, so only numbers go in it, never server strings
        formatter: p => `DM ${p.value[1]}<br>S/N ${p.value[2].toFixed(1)}<br>t ${p.value[0].toFixed(3)} s`,
      },
      visualMap: {
        type: 'continuous', dimension: 2, min: 0, max: maxSnr, right: 0, top: 'middle',
        text: ['S/N', ''], inRange: { color: VIRIDIS, symbolSize: [3, 14] },
      },
      series: [{ type: 'scatter', data: points }],
    })
  }, [points])

  return <div ref={el} className="plot" />
}
