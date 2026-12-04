import pytest
from confluent_kafka import Producer

from pss_candidate_viewer.fetch import PayloadFetcher

pytestmark = pytest.mark.integration


def test_fetches_payload_by_offset(bootstrap_servers, unique_topic, make_value):
    p = Producer({"bootstrap.servers": bootstrap_servers})
    offsets = {}

    def delivered(err, msg):
        assert err is None
        offsets[msg.value()] = msg.offset()

    values = [make_value(payload=bytes([i]) * 8, envelope={"message_id": f"m{i}"})
              for i in range(3)]
    for v in values:
        p.produce(unique_topic, value=v, on_delivery=delivered)
    assert p.flush(10) == 0

    f = PayloadFetcher(bootstrap_servers, unique_topic)
    try:
        # out of order, to show each read seeks rather than following on
        assert f.fetch("m2", 0, offsets[values[2]]) == b"\x02" * 8
        assert f.fetch("m0", 0, offsets[values[0]]) == b"\x00" * 8
    finally:
        f.close()
