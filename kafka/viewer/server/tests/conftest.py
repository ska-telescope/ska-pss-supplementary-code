# kafka/viewer/server/tests/conftest.py
import hashlib
import os
import struct
import uuid

import msgpack
import pytest


def build_value(payload: bytes = bytes(range(64)), envelope: dict | None = None,
                spccl: dict | None = None) -> bytes:
    """A Kafka message value laid out as cheetah sends it: length prefix, msgpack envelope, payload."""
    env = {
        "schema_version": 1,
        "message_id": str(uuid.uuid4()),
        "producer_id": "pss-test",
        "timestamp_utc": 1_700_000_000_000,
        "candidate_type": "single_pulse",
        "payload_mode": "inline",
        "payload_size_bytes": len(payload),
        "checksum_sha256": hashlib.sha256(payload).hexdigest(),
        "spccl": {"node_id": "pss-node-01", "beam_id": "1", "mjd": 61371.6,
                  "dm": 100.0, "width": 4.0, "snr": 261.7, "label": 0},
    }
    if spccl:
        env["spccl"].update(spccl)
    if envelope:
        env.update(envelope)
    packed = msgpack.packb(env, use_bin_type=True)
    return struct.pack(">I", len(packed)) + packed + payload


@pytest.fixture
def make_value():
    return build_value


@pytest.fixture
def bootstrap_servers() -> str:
    return os.environ.get("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")


@pytest.fixture
def unique_topic() -> str:
    return f"test-viewer-{uuid.uuid4().hex[:8]}"
