import { useEffect, useMemo, useRef } from 'react'
import { SNR_SCALE_MAX, SNR_SCALE_MIN, VIRIDIS, sendTimePoints } from './lib/streamState.js'
import { useEcharts } from './useEcharts.js'

// Candidate MJD against the producer's send time. A steady stream is a rising line; gaps,
// steps or points out of order show cheetah's batching and lag.
export default function SendTimePlot({ candidates, onSelect }) {
  const [el, chart] = useEcharts()
  const points = useMemo(() => sendTimePoints(candidates), [candidates])
  // the candidate is looked up at click time, so no lookup table is rebuilt on every batch
  const latest = useRef(candidates)
  useEffect(() => { latest.current = candidates })

  useEffect(() => {
    chart.current.off('click')
    // only clicks on the scatter points, not on the axes or the S/N scale
    chart.current.on('click', 'series', p => {
      const c = latest.current.find(x => x.message_id === p.value[3]) // value[3] is the message_id
      if (c) onSelect(c)
    })
  }, [onSelect])

  useEffect(() => {
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 110, right: 90, top: 20, bottom: 55 },
      xAxis: { type: 'value', name: 'seconds since the first message was sent', nameLocation: 'middle', nameGap: 32, scale: true },
      yAxis: {
        type: 'value', name: 'MJD', nameLocation: 'middle', nameGap: 80, scale: true,
        axisLabel: { formatter: v => v.toFixed(6) },
      },
      tooltip: {
        // the formatter's output is HTML, so only numbers go in it, never server strings
        formatter: p => `MJD ${p.value[1].toFixed(8)}<br>S/N ${p.value[2].toFixed(1)}<br>sent ${p.value[0].toFixed(3)} s`,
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

  return <div ref={el} className="plot-short" />
}
