# kafka/viewer/server/tests/test_viewer_app.py
import pytest
from fastapi.testclient import TestClient

from pss_candidate_viewer.app import create_app
from pss_candidate_viewer.sigproc import FilterbankHeader
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.unit

HEADER = FilterbankHeader(nchans=1024, fch1=1200.0, foff=-0.3, tsamp=0.001, nbits=8)


class FakeFetcher:
    """Stands in for PayloadFetcher: returns the payload held for (partition, offset)."""

    def __init__(self, on_broker=None, error=None):
        self.on_broker = on_broker or {}
        self.error = error
        self.calls = []

    def fetch(self, message_id, partition, offset):
        self.calls.append((message_id, partition, offset))
        if self.error is not None:
            raise self.error
        return self.on_broker.get((partition, offset))


def client(store, header=None, static_dir=None, fetcher=None):
    return TestClient(create_app(store, header, static_dir, tick_s=0.01, fetcher=fetcher))


def test_filterbank_404_without_header():
    r = client(CandidateStore()).get("/api/filterbank")
    assert r.status_code == 404 and "--filterbank" in r.json()["detail"]


def test_filterbank_returns_header():
    r = client(CandidateStore(), HEADER).get("/api/filterbank")
    assert r.status_code == 200 and r.json()["nchans"] == 1024


def test_payload_fetched_from_kafka_then_served_from_cache():
    s = CandidateStore()
    s.add_valid({"message_id": "m1", "partition": 0, "offset": 7})
    fetcher = FakeFetcher({(0, 7): b"\x01\x02\x03"})
    c = client(s, fetcher=fetcher)
    for _ in range(2):
        r = c.get("/api/candidates/m1/payload")
        assert r.status_code == 200 and r.content == b"\x01\x02\x03"
        assert r.headers["content-type"] == "application/octet-stream"
    assert fetcher.calls == [("m1", 0, 7)]


def test_payload_404_for_unknown_candidate():
    fetcher = FakeFetcher()
    r = client(CandidateStore(), fetcher=fetcher).get("/api/candidates/nope/payload")
    assert r.status_code == 404 and "no longer held" in r.json()["detail"]
    assert fetcher.calls == []


def test_payload_404_once_gone_from_the_topic():
    s = CandidateStore()
    s.add_valid({"message_id": "m1", "partition": 0, "offset": 7})
    r = client(s, fetcher=FakeFetcher()).get("/api/candidates/m1/payload")
    assert r.status_code == 404 and "retention" in r.json()["detail"]


def test_payload_503_when_kafka_read_fails():
    s = CandidateStore()
    s.add_valid({"message_id": "m1", "partition": 0, "offset": 7})
    r = client(s, fetcher=FakeFetcher(error=RuntimeError("broker down"))).get(
        "/api/candidates/m1/payload")
    assert r.status_code == 503 and "broker down" in r.json()["detail"]


def test_websocket_snapshot_then_batches():
    s = CandidateStore()
    s.add_valid({"message_id": "old"})
    with client(s).websocket_connect("/ws") as ws:
        snap = ws.receive_json()
        assert snap["type"] == "snapshot"
        assert [c["message_id"] for c in snap["candidates"]] == ["old"]
        assert snap["counters"]["valid"] == 1
        s.add_valid({"message_id": "new"})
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
