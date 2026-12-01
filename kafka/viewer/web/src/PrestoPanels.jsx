import { useEffect, useMemo, useRef } from 'react'
import { SNR_SCALE_MAX, SNR_SCALE_MIN, VIRIDIS, binOverlaps, dmHistogram, snrDmPoints, snrHistogram, toggleBin } from './lib/streamState.js'
import { useEcharts } from './useEcharts.js'

const GRID = { left: 50, right: 12, top: 24, bottom: 36 }

function Histogram({ bins, title, xName, logY, chosen, onChoose }) {
  const [el, chart] = useEcharts()
  useEffect(() => {
    chart.current.off('click')
    chart.current.on('click', 'series', p => onChoose(toggleBin(chosen, bins, p.dataIndex)))
  }, [bins, chosen, onChoose])
  useEffect(() => {
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      title: { text: title, left: 'center', textStyle: { fontSize: 12 } },
      grid: GRID,
      xAxis: {
        type: 'category', name: xName, nameLocation: 'middle', nameGap: 22,
        data: bins.map(b => b.x0.toFixed(Number.isInteger(b.x1 - b.x0) ? 0 : 1)),
      },
      // a log axis cannot show 0, so empty bins are left blank
      yAxis: logY ? { type: 'log', min: 1 } : { type: 'value', minInterval: 1 },
      tooltip: {
        formatter: p => {
          const b = bins[p.dataIndex]
          return `${b.x0.toFixed(1)} to ${b.x1.toFixed(1)}<br>${b.count} candidates`
        },
      },
      series: [{
        type: 'bar', barCategoryGap: 0,
        data: bins.map(b => ({
          value: logY && b.count === 0 ? null : b.count,
          // bars overlapping the chosen range are highlighted; matches --highlight in styles.css
          itemStyle: binOverlaps(b, chosen) ? { color: '#ff5a5f' } : undefined,
        })),
      }],
    })
  }, [bins, title, xName, logY, chosen])
  return <div ref={el} className="panel" />
}

function SnrDm({ points, candidates, onSelect }) {
  const [el, chart] = useEcharts()
  // the candidate is looked up at click time, so no lookup table is rebuilt on every batch
  const latest = useRef(candidates)
  useEffect(() => { latest.current = candidates })
  useEffect(() => {
    chart.current.off('click')
    chart.current.on('click', 'series', p => {
      const c = latest.current.find(x => x.message_id === p.value[3]) // value[3] is the message_id
      if (c) onSelect(c)
    })
  }, [onSelect])
  useEffect(() => {
    chart.current.setOption({
      animation: false,
      backgroundColor: 'transparent',
      title: { text: 'S/N against DM', left: 'center', textStyle: { fontSize: 12 } },
      grid: GRID,
      xAxis: { type: 'value', name: 'DM', nameLocation: 'middle', nameGap: 22, scale: true },
      yAxis: { type: 'value', name: 'S/N', scale: true },
      tooltip: { formatter: p => `DM ${p.value[0]}<br>S/N ${p.value[1].toFixed(1)}` },
      visualMap: {
        show: false, type: 'continuous', dimension: 2,
        min: Math.log10(SNR_SCALE_MIN), max: Math.log10(SNR_SCALE_MAX),
        inRange: { color: VIRIDIS },
      },
      series: [{ type: 'scatter', symbolSize: 4, data: points }],
    })
  }, [points])
  return <div ref={el} className="panel" />
}

// The three summary plots from PRESTO's single pulse search output, for whatever the
// Live tab is currently showing.
export default function PrestoPanels({ candidates, view, onView, onSelect }) {
  const snrBins = useMemo(() => snrHistogram(candidates, view.minSnr), [candidates, view.minSnr])
  const dmBins = useMemo(() => dmHistogram(candidates), [candidates])
  const points = useMemo(() => snrDmPoints(candidates), [candidates])
  return (
    <div className="panels">
      {/* choosing a bin goes back to the table's first page */}
      <Histogram bins={snrBins} title="Number against S/N" xName="S/N" logY
        chosen={view.snrBin} onChoose={snrBin => onView(v => ({ ...v, snrBin, page: 0 }))} />
      <Histogram bins={dmBins} title="Number against DM" xName="DM"
        chosen={view.dmBin} onChoose={dmBin => onView(v => ({ ...v, dmBin, page: 0 }))} />
      <SnrDm points={points} candidates={candidates} onSelect={onSelect} />
    </div>
  )
}
