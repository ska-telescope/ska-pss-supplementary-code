# kafka/viewer/server/pss_candidate_viewer/source.py
"""Background Kafka consumer that feeds a CandidateStore."""
from __future__ import annotations

import logging
import threading
import uuid

from confluent_kafka import Consumer, KafkaError

from .records import process_message
from .store import CandidateStore

log = logging.getLogger(__name__)


class KafkaSource:
    def __init__(self, store: CandidateStore, bootstrap_servers: str, topic: str,
                 from_beginning: bool = False, poll_timeout_s: float = 0.5):
        self._store = store
        self._topic = topic
        self._poll_timeout_s = poll_timeout_s
        self._conf = {
            "bootstrap.servers": bootstrap_servers,
            # a fresh group each start, so the viewer never takes offsets from the real consumer
            "group.id": f"pss-candidate-viewer-{uuid.uuid4().hex[:8]}",
            "auto.offset.reset": "earliest" if from_beginning else "latest",
            "enable.auto.commit": False,
            # EOF events tell us the broker is reachable even when nothing is arriving
            "enable.partition.eof": True,
            "error_cb": self._on_error,
        }
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="kafka-source", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout)

    def _on_error(self, err) -> None:
        log.warning("kafka: %s", err)
        self._store.set_broker_error(str(err))

    def _run(self) -> None:
        try:
            self._consume()
        except Exception as e:
            # the thread is about to end; say so on the page rather than look idle
            log.exception("candidate source stopped")
            self._store.set_broker_error(f"viewer source stopped: {e}")

    def _consume(self) -> None:
        consumer = Consumer(self._conf)
        consumer.subscribe([self._topic])
        try:
            while not self._stop.is_set():
                msg = consumer.poll(self._poll_timeout_s)
                if msg is not None:
                    self._handle(msg)
        finally:
            consumer.close()

    def _handle(self, msg) -> None:
        err = msg.error()
        if err is not None:
            if err.code() == KafkaError._PARTITION_EOF:
                self._store.set_broker_error(None)
            else:
                self._store.set_broker_error(str(err))
            return
        self._store.set_broker_error(None)
        try:
            process_message(self._store, msg.key(), msg.value(),
                            msg.partition(), msg.offset())
        except Exception as e:
            # a bug in our own handling of one message must not stop ingestion
            log.exception("failed to process message at offset %s", msg.offset())
            self._store.add_invalid(f"viewer error: {e}")
