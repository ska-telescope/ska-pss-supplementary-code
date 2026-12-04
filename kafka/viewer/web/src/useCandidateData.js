import { useEffect, useState } from 'react'

async function fetchOr(url, message, read) {
  const r = await fetch(url)
  if (!r.ok) {
    // prefer the server's reason (e.g. retention removed it, or Kafka unreachable)
    const detail = await r.json().then(b => b.detail, () => null)
    throw new Error(detail ? `${message}: ${detail}` : message)
  }
  return read(r)
}

// Shared between every view, so switching between the Candidate and Bow tie tabs neither
// refetches a payload the server reads back from Kafka. The header is fetched once
// per page load (a failure is forgotten so the next view retries); payloads keep the most
// recent few, oldest dropped first.
const MAX_PAYLOADS = 8
let headerPromise = null
const payloads = new Map()

function loadHeader() {
  if (!headerPromise) {
    headerPromise = fetchOr('/api/filterbank',
      'Start the viewer with --filterbank <the input .fil file> to see waterfalls and bow ties.',
      r => r.json())
    headerPromise.catch(() => { headerPromise = null })
  }
  return headerPromise
}

// Map keeps insertion order, so re-inserting marks a payload as the most recently used
function remember(id, buffer) {
  payloads.delete(id)
  payloads.set(id, buffer)
  while (payloads.size > MAX_PAYLOADS) payloads.delete(payloads.keys().next().value)
}

// The filterbank header and the candidate's payload, for the waterfall and the bow tie.
// error explains what is missing in words a user can act on.
export function useCandidateData(candidate) {
  const [header, setHeader] = useState(null)
  const [headerError, setHeaderError] = useState(null)
  const [payload, setPayload] = useState(null)
  const [payloadError, setPayloadError] = useState(null)

  useEffect(() => {
    // responses arriving after unmount are ignored
    let live = true
    loadHeader().then(h => { if (live) setHeader(h) }, e => { if (live) setHeaderError(e.message) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    let live = true
    setPayload(null)
    setPayloadError(null)
    if (candidate.payload_mode !== 'inline') {
      setPayloadError('This candidate\'s payload is not inline (claim check), so there is nothing to draw.')
      return
    }
    const id = candidate.message_id
    const cached = payloads.get(id)
    if (cached) {
      remember(id, cached)
      setPayload(cached)
      return
    }
    fetchOr(`/api/candidates/${encodeURIComponent(id)}/payload`,
      'Payload not available',
      r => r.arrayBuffer())
      .then(buffer => {
        remember(id, buffer)
        if (live) setPayload(buffer)
      }, e => { if (live) setPayloadError(e.message) })
    return () => { live = false }
  }, [candidate.message_id, candidate.payload_mode])

  return { header, payload, error: headerError || payloadError }
}
