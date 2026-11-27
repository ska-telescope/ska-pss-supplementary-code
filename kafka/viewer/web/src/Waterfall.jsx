import { useEffect, useMemo, useRef, useState } from 'react'
import { readSamples, sampleCount, toRgba, waterfallGrid } from './lib/waterfall.js'

const AVERAGING = [1, 2, 4, 8, 16, 32, 64]

async function fetchOr(url, message, read) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(message)
  return read(r)
}

export default function Waterfall({ candidate }) {
  const [header, setHeader] = useState(null)
  const [headerError, setHeaderError] = useState(null)
  const [payload, setPayload] = useState(null)
  const [payloadError, setPayloadError] = useState(null)
  // single pixels are mostly noise; averaging channels makes the sweep visible
  const [chanPerRow, setChanPerRow] = useState(16)
  const [drawError, setDrawError] = useState(null)
  const canvas = useRef(null)

  useEffect(() => {
    fetchOr('/api/filterbank',
      'Start the viewer with --filterbank <the input .fil file> to see waterfalls.',
      r => r.json())
      .then(setHeader, e => setHeaderError(e.message))
  }, [])

  useEffect(() => {
    setPayload(null)
    setPayloadError(null)
    if (candidate.payload_mode !== 'inline') {
      setPayloadError('This candidate\'s payload is not inline (claim check), so there is nothing to draw.')
      return
    }
    fetchOr(`/api/candidates/${encodeURIComponent(candidate.message_id)}/payload`,
      'Payload no longer held: the viewer keeps only the most recent candidates\' payloads.',
      r => r.arrayBuffer())
      .then(setPayload, e => setPayloadError(e.message))
  }, [candidate.message_id, candidate.payload_mode])

  // the averaging actually used: the largest offered choice not above chanPerRow, so the
  // selected option always matches the image even when the file has fewer than 16 channels
  const choices = header ? AVERAGING.filter(n => n <= header.nchans) : []
  const effective = choices.filter(n => n <= chanPerRow).pop() ?? 1

  const image = useMemo(() => {
    if (!header || !payload) return null
    try {
      const nsamples = sampleCount(payload.byteLength, header)
      const samples = readSamples(payload, header)
      const grid = waterfallGrid(samples, header.nchans, nsamples, effective)
      return { grid, rgba: toRgba(grid), nsamples }
    } catch (e) {
      return { error: e.message }
    }
  }, [header, payload, effective])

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
      setDrawError(`cannot draw the waterfall: ${e.message}`)
    }
  }, [image])

  const error = headerError || payloadError || image?.error || drawError
  if (error) return <p className="warn">{error}</p>
  if (!image) return <p>Loading waterfall…</p>

  const top = header.fch1
  // leftover channels that do not fill a whole row are not drawn
  const bottom = header.fch1 + header.foff * (image.grid.rows * effective - 1)
  const durationMs = image.nsamples * header.tsamp * 1000

  return (
    <div className="waterfall">
      <label>
        Channels per row{' '}
        <select value={effective} onChange={e => setChanPerRow(Number(e.target.value))}>
          {choices.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="waterfall-body">
        <div className="freq-axis">
          <span>{top.toFixed(1)} MHz</span>
          <span>frequency</span>
          <span>{bottom.toFixed(1)} MHz</span>
        </div>
        <canvas ref={canvas} />
      </div>
      <div className="time-axis">
        <span>0 ms</span>
        <span>time ({image.nsamples} samples, raw: not dedispersed)</span>
        <span>{durationMs.toFixed(0)} ms</span>
      </div>
    </div>
  )
}
