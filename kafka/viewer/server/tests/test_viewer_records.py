# kafka/viewer/server/tests/test_viewer_records.py
import json

import pytest

from pss_candidate_viewer.records import process_message
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.unit


def test_valid_message_becomes_record_and_payload_is_not_held(make_value):
    s = CandidateStore()
    process_message(s, b"pss-node-01:1", make_value(payload=b"\x07" * 32), 0, 42)
    records, counters, _ = s.snapshot()
    assert counters["valid"] == 1 and counters["invalid"] == 0
    r = records[0]
    assert r["key"] == "pss-node-01:1"
    assert (r["partition"], r["offset"]) == (0, 42)
    assert (r["node_id"], r["beam_id"], r["dm"], r["snr"]) == ("pss-node-01", "1", 100.0, 261.7)
    assert r["payload_size_bytes"] == 32
    # payloads are fetched back from Kafka when viewed, not kept at ingest
    assert s.payload(r["message_id"]) is None
    assert s.location(r["message_id"]) == (0, 42)


def test_bad_checksum_is_counted_invalid(make_value):
    s = CandidateStore()
    process_message(s, b"k", make_value(envelope={"checksum_sha256": "0" * 64}), 0, 0)
    c = s.counters()
    assert c["invalid"] == 1 and "checksum" in c["last_error"]


def test_garbage_is_counted_invalid():
    s = CandidateStore()
    process_message(s, b"k", b"\x00\x00", 0, 0)
    assert s.counters()["invalid"] == 1


def test_missing_value_is_counted_invalid():
    s = CandidateStore()
    process_message(s, b"k", None, 0, 0)
    c = s.counters()
    assert c["invalid"] == 1 and c["last_error"] == "message has no value"


def test_missing_spccl_fields_become_none(make_value):
    s = CandidateStore()
    process_message(s, None, make_value(envelope={"spccl": {}}), 0, 0)
    r = s.snapshot()[0][0]
    assert r["dm"] is None and r["key"] is None


def test_claim_check_message_has_no_payload(make_value):
    s = CandidateStore()
    value = make_value(payload=b"", envelope={
        "payload_mode": "claim_check", "payload_size_bytes": 2_000_000,
        "storage_uri": "s3://b/k", "storage_backend": "s3"})
    process_message(s, b"k", value, 0, 0)
    r = s.snapshot()[0][0]
    assert r["payload_mode"] == "claim_check"
    assert s.payload(r["message_id"]) is None


def test_bytes_spccl_value_becomes_string(make_value):
    s = CandidateStore()
    process_message(s, b"k", make_value(spccl={"node_id": b"pss-node-01"}), 0, 0)
    r = s.snapshot()[0][0]
    assert r["node_id"] == "pss-node-01"
    json.dumps(r, allow_nan=False)


def test_non_finite_spccl_float_becomes_none(make_value):
    s = CandidateStore()
    process_message(s, b"k", make_value(spccl={"dm": float("nan")}), 0, 0)
    r = s.snapshot()[0][0]
    assert r["dm"] is None
    json.dumps(r, allow_nan=False)
