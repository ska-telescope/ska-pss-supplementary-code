# kafka/viewer/server/tests/test_viewer_source.py
import pytest
from confluent_kafka import KafkaError

from pss_candidate_viewer import source as source_mod
from pss_candidate_viewer.source import KafkaSource
from pss_candidate_viewer.store import CandidateStore

pytestmark = pytest.mark.unit


class _Err:
    def __init__(self, code):
        self._code = code

    def code(self):
        return self._code

    def __str__(self):
        return f"error {self._code}"


class _Msg:
    """Just enough of a confluent_kafka Message for KafkaSource._handle."""

    def __init__(self, value=b"x", error=None):
        self._value = value
        self._error = error

    def error(self):
        return self._error

    def key(self):
        return b"pss-node-01:1"

    def value(self):
        return self._value

    def partition(self):
        return 0

    def offset(self):
        return 7


def _source(store):
    # the constructor only builds config; nothing connects until start()
    return KafkaSource(store, "localhost:1", "unused")


def test_unexpected_processing_error_counts_invalid_and_carries_on(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("boom")

    monkeypatch.setattr(source_mod, "process_message", boom)
    store = CandidateStore()
    _source(store)._handle(_Msg())
    counters = store.counters()
    assert counters["invalid"] == 1
    assert "viewer error" in counters["last_error"] and "boom" in counters["last_error"]


def test_on_error_sets_broker_error():
    store = CandidateStore()
    _source(store)._on_error("broker down")
    assert store.counters()["broker_error"] == "broker down"


def test_partition_eof_clears_broker_error():
    store = CandidateStore()
    src = _source(store)
    src._on_error("broker down")
    src._handle(_Msg(value=None, error=_Err(KafkaError._PARTITION_EOF)))
    counters = store.counters()
    assert counters["broker_error"] is None and counters["received"] == 0


def test_other_message_error_sets_broker_error():
    store = CandidateStore()
    _source(store)._handle(_Msg(value=None, error=_Err(KafkaError._TRANSPORT)))
    counters = store.counters()
    assert counters["broker_error"] == f"error {KafkaError._TRANSPORT}"
    assert counters["received"] == 0


def test_source_failure_is_reported(monkeypatch):
    # a fatal error outside per-message handling must show on the page, not vanish
    def broken_consumer(conf):
        raise RuntimeError("no such broker config")

    monkeypatch.setattr(source_mod, "Consumer", broken_consumer)
    store = CandidateStore()
    KafkaSource(store, "localhost:9092", "t")._run()
    assert store.counters()["broker_error"] == "viewer source stopped: no such broker config"
