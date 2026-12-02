import { useEffect, useMemo } from 'react'
import { SNR_SCALE_MAX, SNR_SCALE_MIN, VIRIDIS, plotPoints } from './lib/streamState.js'
import { useEcharts, useSelectOnClick } from './useEcharts.js'

export default function DmTimePlot({ candidates, onSelect }) {
  const [el, chart] = useEcharts()
  const points = useMemo(() => plotPoints(candidates), [candidates])
  useSelectOnClick(chart, candidates, onSelect)

  useEffect(() => {
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 70, right: 90, top: 20, bottom: 55 },
      xAxis: { type: 'value', name: 'time since first candidate (s)', nameLocation: 'middle', nameGap: 32, scale: true },
      yAxis: { type: 'value', name: 'DM (pc cm⁻³)', nameLocation: 'middle', nameGap: 50 },
      tooltip: {
        // the formatter's output is HTML, so only numbers go in it, never server strings
        formatter: p => `DM ${p.value[1].toFixed(1)}<br>S/N ${p.value[2].toFixed(1)}<br>t ${p.value[0].toFixed(3)} s`,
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
