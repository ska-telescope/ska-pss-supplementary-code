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
