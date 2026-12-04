# kafka/viewer/server/tests/test_viewer_store.py
import pytest

from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.unit


def rec(i):
    return {"message_id": f"m{i}", "dm": float(i)}


def test_add_valid_assigns_increasing_seq_and_counts():
    s = CandidateStore()
    a = s.add_valid(rec(1))
    b = s.add_valid(rec(2))
    assert (a["seq"], b["seq"]) == (1, 2)
    records, counters, last_seq = s.snapshot()
    assert [r["message_id"] for r in records] == ["m1", "m2"]
    assert counters["valid"] == 2 and counters["received"] == 2
    assert last_seq == 2


def test_history_keeps_newest():
    s = CandidateStore(history=3)
    for i in range(5):
        s.add_valid(rec(i))
    records, _, _ = s.snapshot()
    assert [r["message_id"] for r in records] == ["m2", "m3", "m4"]


def test_since_returns_only_newer_records():
    s = CandidateStore()
    for i in range(3):
        s.add_valid(rec(i))
    records, dropped, _, last_seq = s.since(1)
    assert [r["seq"] for r in records] == [2, 3]
    assert dropped == 0 and last_seq == 3
    assert s.since(3)[0] == []


def test_since_reports_records_evicted_before_sending():
    s = CandidateStore(history=3)
    for i in range(5):
        s.add_valid(rec(i))
    records, dropped, _, _ = s.since(0)
    assert [r["seq"] for r in records] == [3, 4, 5]
    assert dropped == 2


def test_payload_cache_evicts_least_recently_used_by_bytes():
    s = CandidateStore(payload_cache_bytes=10)
    s.cache_payload("m0", b"abcd")
    s.cache_payload("m1", b"abcd")
    assert s.payload("m0") == b"abcd"  # m0 is now the most recently used
    s.cache_payload("m2", b"abcd")
    assert s.payload("m1") is None
    assert s.payload("m0") == b"abcd" and s.payload("m2") == b"abcd"
    assert s.counters()["payloads_held"] == 2


def test_payload_larger_than_cache_is_not_held():
    s = CandidateStore(payload_cache_bytes=3)
    s.cache_payload("m0", b"abcd")
    assert s.payload("m0") is None


def test_location_of_held_record():
    s = CandidateStore()
    s.add_valid({"message_id": "m1", "partition": 2, "offset": 41})
    assert s.location("m1") == (2, 41)
    assert s.location("unknown") is None


def test_location_forgotten_with_evicted_record():
    s = CandidateStore(history=2)
    for i in range(3):
        s.add_valid({"message_id": f"m{i}", "partition": 0, "offset": i})
    assert s.location("m0") is None
    assert s.location("m1") == (0, 1) and s.location("m2") == (0, 2)
    assert len(s._locations) == 2


def test_add_invalid_counts_and_keeps_last_error():
    s = CandidateStore()
    s.add_invalid("first")
    s.add_invalid("second")
    c = s.counters()
    assert c["invalid"] == 2 and c["received"] == 2 and c["last_error"] == "second"


def test_broker_error_set_and_cleared():
    s = CandidateStore()
    s.set_broker_error("all brokers down")
    assert s.counters()["broker_error"] == "all brokers down"
    s.set_broker_error(None)
    assert s.counters()["broker_error"] is None


def test_rate_counts_arrivals_in_last_second():
    now = [100.0]
    s = CandidateStore(clock=lambda: now[0])
    s.add_valid(rec(0))
    now[0] = 100.5
    s.add_valid(rec(1))
    s.add_invalid("bad")
    assert s.counters()["rate_per_s"] == 3
    now[0] = 101.2
    assert s.counters()["rate_per_s"] == 2


def test_arrivals_are_pruned_on_add_without_reading_counters():
    now = [100.0]
    s = CandidateStore(clock=lambda: now[0])
    for i in range(5):
        s.add_valid(rec(i))
    now[0] = 101.5
    s.add_invalid("bad")
    assert len(s._arrivals) == 1
