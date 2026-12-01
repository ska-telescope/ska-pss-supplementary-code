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

  const [full, setFull] = useState(null)

  // Dedispersion is the expensive step (trial DMs x samples x channels). It runs in a
  // timeout rather than during render so the loading text paints first, and changing the
  // binning reuses its result rather than dedispersing again.
  useEffect(() => {
    setFull(null)
    if (!header || !payload) return
    const timer = setTimeout(() => {
      try {
        const nsamples = sampleCount(payload.byteLength, header)
        const samples = readSamples(payload, header)
        setFull({ grid: bowtie(samples, header, nsamples, trialDms(candidate.dm)) })
      } catch (e) {
        setFull({ error: e.message })
      }
    }, 0)
    return () => clearTimeout(timer)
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
  // the candidate's own DM as a dashed line through the centre of its row (the middle row,
  // as trialDms places it); rows run linearly from dmTop down to 0
  let markerTop = null
  if (typeof candidate.dm === 'number' && dmTop > 0) {
    const row = ((dmTop - candidate.dm) / dmTop) * (grid.rows - 1)
    markerTop = Math.min(100, Math.max(0, ((row + 0.5) / grid.rows) * 100))
  }

  const onMove = e => {
    // offsetX/Y and clientWidth/Height are both inside the border, so it does not skew them
    const { offsetX, offsetY } = e.nativeEvent
    const col = Math.floor((offsetX / e.currentTarget.clientWidth) * grid.cols)
    const row = Math.floor((offsetY / e.currentTarget.clientHeight) * grid.rows)
    if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return setHover(null)
    const i = row * grid.cols + col
    setHover({ dm: grid.dms[row], tMs: (col + 0.5) * colMs, value: grid.values[i], coverage: grid.coverage[i] })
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
          ? `DM ${hover.dm.toFixed(1)}, t ${hover.tMs.toFixed(1)} ms, S/N ${hover.value.toFixed(1)}, ` +
            `${(hover.coverage * 100).toFixed(0)}% of channels`
          : 'Grey: the payload is shorter than the dispersion sweep at that DM and time, so only part of ' +
            'the band is summed. ' +
            'Dashed line: the candidate\'s DM.'}
      </p>
    </div>
  )
}
