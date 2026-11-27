# kafka/viewer/server/tests/test_viewer_app.py
import pytest
from fastapi.testclient import TestClient

from pss_candidate_viewer.app import create_app
from pss_candidate_viewer.sigproc import FilterbankHeader
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.unit

HEADER = FilterbankHeader(nchans=1024, fch1=1200.0, foff=-0.3, tsamp=0.001, nbits=8)


def client(store, header=None, static_dir=None):
    return TestClient(create_app(store, header, static_dir, tick_s=0.01))


def test_filterbank_404_without_header():
    r = client(CandidateStore()).get("/api/filterbank")
    assert r.status_code == 404 and "--filterbank" in r.json()["detail"]


def test_filterbank_returns_header():
    r = client(CandidateStore(), HEADER).get("/api/filterbank")
    assert r.status_code == 200 and r.json()["nchans"] == 1024


def test_payload_bytes_and_404():
    s = CandidateStore()
    s.add_valid({"message_id": "m1"}, b"\x01\x02\x03")
    c = client(s)
    r = c.get("/api/candidates/m1/payload")
    assert r.status_code == 200 and r.content == b"\x01\x02\x03"
    assert r.headers["content-type"] == "application/octet-stream"
    assert c.get("/api/candidates/nope/payload").status_code == 404


def test_websocket_snapshot_then_batches():
    s = CandidateStore()
    s.add_valid({"message_id": "old"}, None)
    with client(s).websocket_connect("/ws") as ws:
        snap = ws.receive_json()
        assert snap["type"] == "snapshot"
        assert [c["message_id"] for c in snap["candidates"]] == ["old"]
        assert snap["counters"]["valid"] == 1
        s.add_valid({"message_id": "new"}, None)
        for _ in range(200):
            msg = ws.receive_json()
            assert msg["type"] == "batch"
            if msg["candidates"]:
                break
        assert [c["message_id"] for c in msg["candidates"]] == ["new"]
        assert msg["dropped"] == 0 and msg["counters"]["valid"] == 2


def test_serves_built_front_end(tmp_path):
    (tmp_path / "index.html").write_text("<html>viewer</html>")
    r = client(CandidateStore(), static_dir=tmp_path).get("/")
    assert r.status_code == 200 and "viewer" in r.text
