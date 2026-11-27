import * as echarts from 'echarts'
import { useEffect, useMemo, useRef } from 'react'
import { SNR_SCALE_MAX, SNR_SCALE_MIN, plotPoints } from './lib/streamState.js'

// viridis without its darkest stop, so faint candidates still show on a dark background
const VIRIDIS = ['#3b528b', '#21918c', '#5ec962', '#fde725']

export default function DmTimePlot({ candidates, onSelect }) {
  const el = useRef(null)
  const chart = useRef(null)
  const points = useMemo(() => plotPoints(candidates), [candidates])
  const byId = useMemo(() => new Map(candidates.map(c => [c.message_id, c])), [candidates])

  useEffect(() => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    chart.current = echarts.init(el.current, dark ? 'dark' : undefined)
    const resize = () => chart.current.resize()
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      chart.current.dispose()
    }
  }, [])

  useEffect(() => {
    chart.current.off('click')
    // only clicks on the scatter points, not on the axes or the S/N scale
    chart.current.on('click', 'series', p => {
      const c = byId.get(p.value[3]) // value[3] is the message_id
      if (c) onSelect(c)
    })
  }, [byId, onSelect])

  useEffect(() => {
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 70, right: 90, top: 20, bottom: 55 },
      xAxis: { type: 'value', name: 'time since first candidate (s)', nameLocation: 'middle', nameGap: 32, scale: true },
      yAxis: { type: 'value', name: 'DM (pc cm⁻³)', nameLocation: 'middle', nameGap: 50 },
      tooltip: {
        // the formatter's output is HTML, so only numbers go in it, never server strings
        formatter: p => `DM ${p.value[1]}<br>S/N ${p.value[2].toFixed(1)}<br>t ${p.value[0].toFixed(3)} s`,
      },
      visualMap: {
        // colour and size follow log S/N (value[4]); the labels show plain S/N
        type: 'continuous', dimension: 4,
        min: Math.log10(SNR_SCALE_MIN), max: Math.log10(SNR_SCALE_MAX),
        formatter: v => (10 ** v).toFixed(0),
        right: 0, top: 'middle', text: ['S/N', ''],
        inRange: { color: VIRIDIS, symbolSize: [4, 14] },
      },
      series: [{ type: 'scatter', data: points }],
    })
  }, [points])

  return <div ref={el} className="plot" />
}
