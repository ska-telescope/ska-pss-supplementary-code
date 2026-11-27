# kafka/viewer/server/tests/test_viewer_source_integration.py
import time

import pytest
from confluent_kafka import Producer

from pss_candidate_viewer.source import KafkaSource
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.integration


def _wait(predicate, timeout=20.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.1)
    return False


def test_source_reads_valid_and_invalid_messages(bootstrap_servers, unique_topic, make_value):
    p = Producer({"bootstrap.servers": bootstrap_servers})
    for dm in (10.0, 20.0, 30.0):
        p.produce(unique_topic, key=b"pss-node-01:1", value=make_value(spccl={"dm": dm}))
    p.produce(unique_topic, key=b"pss-node-01:1", value=b"not a candidate")
    assert p.flush(10) == 0

    store = CandidateStore()
    source = KafkaSource(store, bootstrap_servers, unique_topic, from_beginning=True)
    source.start()
    try:
        assert _wait(lambda: store.counters()["received"] == 4), store.counters()
    finally:
        source.stop()

    records, counters, _ = store.snapshot()
    assert counters["valid"] == 3 and counters["invalid"] == 1
    assert sorted(r["dm"] for r in records) == [10.0, 20.0, 30.0]
    assert counters["broker_error"] is None
