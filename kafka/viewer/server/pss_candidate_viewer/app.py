# kafka/viewer/server/pss_candidate_viewer/app.py
"""FastAPI app: candidate stream over a WebSocket, payload and filterbank endpoints,
and the built front end."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

from .fetch import PayloadFetcher
from .sigproc import FilterbankHeader
from .store import CandidateStore

log = logging.getLogger(__name__)


def create_app(store: CandidateStore, header: FilterbankHeader | None = None,
               static_dir: Path | None = None, tick_s: float = 0.2,
               fetcher: PayloadFetcher | None = None) -> FastAPI:
    app = FastAPI(title="PSS candidate viewer")

    @app.get("/api/filterbank")
    def filterbank() -> dict:
        if header is None:
            raise HTTPException(404, "viewer was started without --filterbank")
        return header.as_dict()

    @app.get("/api/candidates/{message_id}/payload")
    def payload(message_id: str) -> Response:
        # a plain def, so FastAPI runs it on a worker thread and the Kafka read cannot
        # block the event loop
        data = store.payload(message_id)
        if data is None:
            location = store.location(message_id)
            if location is None or fetcher is None:
                raise HTTPException(404, "candidate no longer held by the viewer")
            try:
                data = fetcher.fetch(message_id, *location)
            except Exception as e:
                raise HTTPException(503, f"could not read the payload from Kafka: {e}")
            if data is None:
                raise HTTPException(404, "payload no longer on the topic (retention has removed it)")
            store.cache_payload(message_id, data)
        return Response(content=data, media_type="application/octet-stream")

    @app.websocket("/ws")
    async def stream(ws: WebSocket) -> None:
        await ws.accept()
        records, counters, last_seq = store.snapshot()
        try:
            await ws.send_json({"type": "snapshot", "candidates": records, "counters": counters})
            while True:
                await asyncio.sleep(tick_s)
                # a slow browser just asks for more at once; anything evicted meanwhile is
                # reported as dropped rather than holding up the Kafka thread
                records, dropped, counters, last_seq = store.since(last_seq)
                await ws.send_json({"type": "batch", "candidates": records,
                                    "dropped": dropped, "counters": counters})
        except Exception as e:
            # a client going away surfaces as WebSocketDisconnect, RuntimeError or a
            # closed-connection error from the server library; whichever it is, it ends
            # this client only. CancelledError is a BaseException, so shutdown still
            # propagates.
            log.debug("websocket client ended: %r", e)
            return

    # mounted last so the API routes above take priority
    if static_dir is not None and Path(static_dir).is_dir():
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="web")
    return app
