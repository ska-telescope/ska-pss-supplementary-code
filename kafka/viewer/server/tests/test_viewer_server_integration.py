# kafka/viewer/server/tests/test_viewer_server_integration.py
"""Runs the app under real uvicorn, since TestClient never touches the server's
WebSocket support and so cannot catch a missing WebSocket library."""
import json
import socket
import threading
import time

import pytest
import uvicorn

from pss_candidate_viewer.app import create_app
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.integration


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_websocket_served_by_uvicorn():
    # imported here so a missing library fails this test, not collection of the module
    from websockets.sync.client import connect

    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(create_app(CandidateStore()), host="127.0.0.1",
                                           port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        deadline = time.time() + 10
        while not server.started and time.time() < deadline:
            time.sleep(0.05)
        assert server.started
        with connect(f"ws://127.0.0.1:{port}/ws", open_timeout=5) as ws:
            assert json.loads(ws.recv(timeout=5))["type"] == "snapshot"
    finally:
        server.should_exit = True
        thread.join(10)
