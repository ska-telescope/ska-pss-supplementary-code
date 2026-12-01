import { useEffect, useMemo, useRef, useState } from 'react'
import { binColumns, bowtie, shadePartial, trialDms } from './lib/bowtie.js'
import { readSamples, sampleCount, toRgba } from './lib/waterfall.js'
import { useCandidateData } from './useCandidateData.js'

const BINNING = [1, 2, 4, 8, 16]

export default function BowTie({ candidate }) {
  const { header, payload, error: loadError } = useCandidateData(candidate)
  const [binning, setBinning] = useState(1)
  const [hover, setHover] = useState(null)
  const [drawError, setDrawError] = useState(null)
  const canvas = useRef(null)

  // dedispersion is the expensive step (trial DMs x samples x channels), so changing the
  // binning reuses it rather than dedispersing again
  const full = useMemo(() => {
    if (!header || !payload) return null
    try {
      const nsamples = sampleCount(payload.byteLength, header)
      const samples = readSamples(payload, header)
      return { grid: bowtie(samples, header, nsamples, trialDms(candidate.dm)) }
    } catch (e) {
      return { error: e.message }
    }
  }, [header, payload, candidate.dm])

  const image = useMemo(() => {
    if (!full || full.error) return full
    const grid = binColumns(full.grid, binning)
    return { grid, rgba: shadePartial(toRgba(grid), grid.coverage) }
  }, [full, binning])

  useEffect(() => {
    setDrawError(null)
    if (!image || image.error) return
    // an exception thrown here would unmount the whole app, so show it instead
    try {
      const c = canvas.current
      c.width = image.grid.cols
      c.height = image.grid.rows
      c.getContext('2d').putImageData(new ImageData(image.rgba, image.grid.cols, image.grid.rows), 0, 0)
    } catch (e) {
      setDrawError(`cannot draw the bow tie: ${e.message}`)
    }
  }, [image])

  const error = loadError || image?.error || drawError
  if (error) return <p className="warn">{error}</p>
  if (!image) return <p>Dedispersing…</p>

  const { grid } = image
  const dmTop = grid.dms[0]
  const colMs = binning * header.tsamp * 1000
  const durationMs = grid.cols * colMs
  // the candidate's own DM as a dashed line; trialDms puts it on the middle row
  const markerTop = typeof candidate.dm === 'number' && dmTop > 0 ? ((dmTop - candidate.dm) / dmTop) * 100 : null

  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const col = Math.floor(((e.clientX - r.left) / r.width) * grid.cols)
    const row = Math.floor(((e.clientY - r.top) / r.height) * grid.rows)
    if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return setHover(null)
    const i = row * grid.cols + col
    setHover({ dm: grid.dms[row], tMs: col * colMs, value: grid.values[i], coverage: grid.coverage[i] })
  }

  return (
    <div className="waterfall">
      <label>
        Time samples per column{' '}
        <select value={binning} onChange={e => setBinning(Number(e.target.value))}>
          {BINNING.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="waterfall-body">
        <div className="freq-axis">
          <span>DM {dmTop.toFixed(1)}</span>
          <span>trial DM</span>
          <span>DM 0</span>
        </div>
        <div className="bowtie-canvas">
          <canvas ref={canvas} onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
          {markerTop != null && <div className="dm-marker" style={{ top: `${markerTop}%` }} />}
        </div>
      </div>
      <div className="time-axis">
        <span>0 ms</span>
        <span>time from arrival at the top of the band</span>
        <span>{durationMs.toFixed(0)} ms</span>
      </div>
      <p className="hint">
        {hover
          ? `DM ${hover.dm.toFixed(1)}, t ${hover.tMs.toFixed(0)} ms, value ${hover.value.toFixed(1)}, ` +
            `${(hover.coverage * 100).toFixed(0)}% of channels`
          : 'Grey: only part of the band is inside the payload at that DM and time, so the sum is partial. ' +
            'Dashed line: the candidate\'s DM.'}
      </p>
    </div>
  )
}
