# kafka/viewer/server/pss_candidate_viewer/records.py
"""Turn one Kafka message into a candidate record, or count it as invalid."""
from __future__ import annotations

import math
from typing import Any

from pss_sdp_consumer.contract import (
    ContractViolationError,
    EnvelopeDecodeError,
    parse_value,
    validate,
)

from .store import CandidateStore

_ENVELOPE_FIELDS = ("message_id", "producer_id", "timestamp_utc", "schema_version",
                    "candidate_type", "payload_mode", "payload_size_bytes", "checksum_sha256")
_SPCCL_FIELDS = ("node_id", "beam_id", "mjd", "dm", "width", "snr", "label")


def _json_safe(value: Any) -> Any:
    """Make an unchecked spccl value safe for strict JSON, so one odd message cannot
    break the WebSocket for every client that later receives it in history."""
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def build_record(envelope: dict[str, Any], key: bytes | None,
                 partition: int, offset: int) -> dict[str, Any]:
    spccl = envelope.get("spccl") or {}
    record = {f: envelope.get(f) for f in _ENVELOPE_FIELDS}
    # the contract does not yet require each spccl field, so missing ones become None
    record.update({f: _json_safe(spccl.get(f)) for f in _SPCCL_FIELDS})
    record["key"] = key.decode("utf-8", errors="replace") if key is not None else None
    record["partition"] = partition
    record["offset"] = offset
    return record


def process_message(store: CandidateStore, key: bytes | None, value: bytes | None,
                    partition: int, offset: int) -> None:
    if value is None:
        store.add_invalid("message has no value")
        return
    try:
        envelope, payload = parse_value(value)
        validate(envelope, payload)
    except (EnvelopeDecodeError, ContractViolationError) as e:
        store.add_invalid(str(e))
        return
    # the payload is not kept: the viewer fetches it back from Kafka when it is opened
    store.add_valid(build_record(envelope, key, partition, offset))
