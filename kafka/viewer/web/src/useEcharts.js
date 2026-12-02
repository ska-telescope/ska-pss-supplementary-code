import * as echarts from 'echarts'
import { useEffect, useRef } from 'react'

// An ECharts instance on a div: follows window resizes and is disposed on unmount.
// Call it before any effect that uses the chart, so the chart exists when that effect runs.
export function useEcharts() {
  const el = useRef(null)
  const chart = useRef(null)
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
  return [el, chart]
}

// Opens a candidate when a scatter point is clicked. Points carry the message_id at
// value[3]; the candidate is looked up at click time in the latest list, so no lookup table
// is rebuilt on every batch. Call it after useEcharts.
export function useSelectOnClick(chart, candidates, onSelect) {
  const latest = useRef(candidates)
  useEffect(() => { latest.current = candidates })
  useEffect(() => {
    chart.current.off('click')
    // only clicks on the points, not on the axes or a colour scale
    chart.current.on('click', 'series', p => {
      const c = latest.current.find(x => x.message_id === p.value[3])
      if (c) onSelect(c)
    })
  }, [chart, onSelect])
}
