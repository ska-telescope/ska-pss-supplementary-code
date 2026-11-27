import { useEffect, useReducer } from 'react'
import { initialState, streamReducer } from './lib/streamState.js'

const RECONNECT_MS = 3000

// Connects to /ws, feeds server messages straight into the reducer, and reconnects
// after a few seconds if the connection drops.
export function useCandidateStream() {
  const [state, dispatch] = useReducer(streamReducer, initialState)

  useEffect(() => {
    let ws = null
    let timer = null
    let closed = false

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${window.location.host}/ws`)
      ws.onmessage = ev => dispatch(JSON.parse(ev.data))
      ws.onclose = () => {
        if (closed) return
        dispatch({ type: 'connection', status: 'reconnecting' })
        timer = setTimeout(connect, RECONNECT_MS)
      }
    }
    connect()

    return () => {
      closed = true
      clearTimeout(timer)
      if (ws) ws.close()
    }
  }, [])

  return [state, dispatch]
}
