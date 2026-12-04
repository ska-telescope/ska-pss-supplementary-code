import pytest

from pss_candidate_viewer.fetch import PayloadFetcher

pytestmark = pytest.mark.unit


class FakeMessage:
    def __init__(self, offset, value=None, error=None):
        self._offset, self._value, self._error = offset, value, error

    def offset(self):
        return self._offset

    def value(self):
        return self._value

    def error(self):
        return self._error


class FakeConsumer:
    """Replays queued poll results; records what it was assigned."""

    def __init__(self, messages):
        self.messages = list(messages)
        self.assigned = []

    def assign(self, partitions):
        self.assigned.append([(tp.topic, tp.partition, tp.offset) for tp in partitions])

    def poll(self, timeout):
        return self.messages.pop(0) if self.messages else None

    def close(self):
        pass


def fetcher_with(messages, timeout_s=0.2):
    consumer = FakeConsumer(messages)
    return PayloadFetcher("unused:9092", "topic-a", timeout_s=timeout_s,
                          consumer_factory=lambda conf: consumer), consumer


def test_returns_payload_of_message_at_offset(make_value):
    value = make_value(payload=b"\x05" * 16, envelope={"message_id": "m1"})
    f, consumer = fetcher_with([None, FakeMessage(9, value)])
    assert f.fetch("m1", 3, 9) == b"\x05" * 16
    assert consumer.assigned == [[("topic-a", 3, 9)]]


def test_none_when_offset_already_deleted(make_value):
    # retention removed offset 9, so the consumer resets to the earliest held message
    f, _ = fetcher_with([FakeMessage(12, make_value(envelope={"message_id": "m4"}))])
    assert f.fetch("m1", 0, 9) is None


def test_none_when_message_at_offset_is_another_candidate(make_value):
    # the topic was deleted and recreated, so the offset now holds something else
    f, _ = fetcher_with([FakeMessage(9, make_value(envelope={"message_id": "other"}))])
    assert f.fetch("m1", 0, 9) is None


def test_raises_on_kafka_error():
    class Err:
        def code(self):
            return -1

        def __str__(self):
            return "broker down"

    f, _ = fetcher_with([FakeMessage(9, error=Err())])
    with pytest.raises(RuntimeError, match="broker down"):
        f.fetch("m1", 0, 9)


def test_raises_on_timeout():
    f, _ = fetcher_with([], timeout_s=0.05)
    with pytest.raises(RuntimeError, match="timed out"):
        f.fetch("m1", 0, 9)
