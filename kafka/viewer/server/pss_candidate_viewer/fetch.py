# kafka/viewer/server/pss_candidate_viewer/fetch.py
"""Read one candidate's payload back from Kafka by partition and offset.

The topic keeps every message until retention removes it, so the viewer holds only each
candidate's offset and fetches the payload when someone opens it.
"""
from __future__ import annotations

import threading
import time
import uuid
from typing import Callable

from confluent_kafka import Consumer, TopicPartition

from pss_sdp_consumer.contract import parse_value


class PayloadFetcher:
    def __init__(self, bootstrap_servers: str, topic: str, timeout_s: float = 10.0,
                 consumer_factory: Callable[[dict], Consumer] = Consumer):
        self._topic = topic
        self._timeout_s = timeout_s
        self._conf = {
            "bootstrap.servers": bootstrap_servers,
            # only assign() is used, so the group never joins or commits; it is unique
            # anyway so it can never touch another consumer's offsets
            "group.id": f"pss-candidate-viewer-fetch-{uuid.uuid4().hex[:8]}",
            "enable.auto.commit": False,
            # a deleted offset resets to the earliest message held; fetch() spots the
            # offset mismatch and reports the payload as gone
            "auto.offset.reset": "earliest",
        }
        self._consumer_factory = consumer_factory
        self._consumer: Consumer | None = None
        # a Consumer is not safe for concurrent use and web requests run on a thread pool
        self._lock = threading.Lock()

    def fetch(self, message_id: str, partition: int, offset: int) -> bytes | None:
        """The payload of message_id, or None once the topic no longer holds it.
        Raises RuntimeError if Kafka cannot be read in time."""
        with self._lock:
            if self._consumer is None:
                self._consumer = self._consumer_factory(self._conf)
            self._consumer.assign([TopicPartition(self._topic, partition, offset)])
            deadline = time.monotonic() + self._timeout_s
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise RuntimeError(f"timed out reading offset {offset} from Kafka")
                msg = self._consumer.poll(min(remaining, 0.5))
                if msg is None:
                    continue
                if msg.error() is not None:
                    raise RuntimeError(f"reading offset {offset} from Kafka: {msg.error()}")
                if msg.offset() != offset:
                    return None
                envelope, payload = parse_value(msg.value())
                # an offset can be reused if the topic is deleted and recreated
                if envelope.get("message_id") != message_id:
                    return None
                return payload

    def close(self) -> None:
        with self._lock:
            if self._consumer is not None:
                self._consumer.close()
                self._consumer = None
