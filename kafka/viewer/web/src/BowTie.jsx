import { useEffect, useMemo, useRef, useState } from 'react'
import { binColumns, bowtie, centreWindow, shadePartial, trialDms } from './lib/bowtie.js'
import { readSamples, sampleCount, toRgba } from './lib/waterfall.js'
import { useCandidateData } from './useCandidateData.js'

const BINNING = [1, 2, 4, 8, 16]

// The row to centre the image on: the trial DM closest to the candidate's, or the middle
// row when the candidate has no numeric DM.
function candidateRow(dms, dm) {
  if (typeof dm !== 'number') return Math.floor(dms.length / 2)
  let best = 0
  dms.forEach((v, i) => { if (Math.abs(v - dm) < Math.abs(dms[best] - dm)) best = i })
  return best
}

// a time in ms with an explicit sign, so times before the pulse read as negative
const signed = (ms, digits) => (ms > 0 ? '+' : '') + ms.toFixed(digits)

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
        const dms = trialDms(candidate.dm)
        // cheetah's cutout puts the pulse some way in, so centre on it rather than on the
        // start of the payload
        setFull({ grid: centreWindow(bowtie(samples, header, nsamples, dms), candidateRow(dms, candidate.dm)) })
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
  // grid.tMin is the time of column 0 relative to the pulse, in samples; column j of the
  // binned grid spans samples tMin + j * binning onwards
  const tsampMs = header.tsamp * 1000
  const firstMs = grid.tMin * tsampMs
  const lastMs = (grid.tMin + grid.cols * binning - 1) * tsampMs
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
    setHover({ dm: grid.dms[row], tMs: (grid.tMin + col * binning + (binning - 1) / 2) * tsampMs, value: grid.values[i], coverage: grid.coverage[i] })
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
        <span>{signed(firstMs, 0)} ms</span>
        <span>0 ms (pulse), time of arrival at the top of the band</span>
        <span>{signed(lastMs, 0)} ms</span>
      </div>
      <p className="hint">
        {hover
          ? `DM ${hover.dm.toFixed(1)}, t ${signed(hover.tMs, 1)} ms, S/N ${hover.value.toFixed(1)}, ` +
            `${(hover.coverage * 100).toFixed(0)}% of channels`
          : 'Centred on the pulse. Grey: part or all of the band falls outside the payload at that DM ' +
            'and time, so only part of the band is summed. Dashed line: the candidate\'s DM.'}
      </p>
    </div>
  )
}
