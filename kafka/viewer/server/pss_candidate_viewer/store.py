# kafka/viewer/server/pss_candidate_viewer/store.py
"""Candidate history, payload cache and counters.

Written by the Kafka thread, read by the web app, so every method takes the lock.
"""
from __future__ import annotations

import threading
import time
from collections import OrderedDict, deque
from itertools import islice
from typing import Any, Callable


class CandidateStore:
    def __init__(self, history: int = 20_000, payload_cache_bytes: int = 256 * 1024 * 1024,
                 clock: Callable[[], float] = time.monotonic):
        self._lock = threading.Lock()
        self._records: deque[dict[str, Any]] = deque(maxlen=history)
        # message_id -> (partition, offset) for each held record, to fetch its payload
        self._locations: dict[str, tuple[int, int]] = {}
        self._payloads: OrderedDict[str, bytes] = OrderedDict()
        self._payload_bytes = 0
        self._payload_cap = payload_cache_bytes
        self._seq = 0
        self._valid = 0
        self._invalid = 0
        self._last_error: str | None = None
        self._broker_error: str | None = None
        self._arrivals: deque[float] = deque()
        self._clock = clock

    def add_valid(self, record: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._seq += 1
            stored = dict(record, seq=self._seq)
            if len(self._records) == self._records.maxlen:
                # the append below evicts the oldest record, so forget where it lives
                self._locations.pop(self._records[0]["message_id"], None)
            self._records.append(stored)
            if stored.get("partition") is not None and stored.get("offset") is not None:
                self._locations[stored["message_id"]] = (stored["partition"], stored["offset"])
            self._valid += 1
            self._record_arrival_locked()
            return stored

    def location(self, message_id: str) -> tuple[int, int] | None:
        """(partition, offset) of a held record, or None once it has left the history."""
        with self._lock:
            return self._locations.get(message_id)

    def cache_payload(self, message_id: str, payload: bytes) -> None:
        with self._lock:
            self._cache_payload(message_id, payload)

    def add_invalid(self, error: str) -> None:
        with self._lock:
            self._invalid += 1
            self._last_error = error
            self._record_arrival_locked()

    def set_broker_error(self, error: str | None) -> None:
        with self._lock:
            self._broker_error = error

    def payload(self, message_id: str) -> bytes | None:
        with self._lock:
            data = self._payloads.get(message_id)
            if data is not None:
                self._payloads.move_to_end(message_id)  # least recently used goes first
            return data

    def counters(self) -> dict[str, Any]:
        with self._lock:
            return self._counters_locked()

    def snapshot(self) -> tuple[list[dict[str, Any]], dict[str, Any], int]:
        """All held records, counters, and the seq of the newest record."""
        with self._lock:
            return list(self._records), self._counters_locked(), self._seq

    def since(self, last_seq: int) -> tuple[list[dict[str, Any]], int, dict[str, Any], int]:
        """Records newer than last_seq, how many were evicted before they could be sent,
        counters, and the seq to pass next time."""
        with self._lock:
            counters = self._counters_locked()
            if not self._records or last_seq >= self._seq:
                return [], 0, counters, self._seq
            # seqs are contiguous, so the oldest held seq tells us where to start
            oldest = self._records[0]["seq"]
            dropped = max(0, oldest - last_seq - 1)
            start = max(0, last_seq + 1 - oldest)
            return list(islice(self._records, start, None)), dropped, counters, self._seq

    def _cache_payload(self, message_id: str, payload: bytes) -> None:
        if len(payload) > self._payload_cap:
            return
        old = self._payloads.pop(message_id, None)
        if old is not None:
            self._payload_bytes -= len(old)
        self._payloads[message_id] = payload
        self._payload_bytes += len(payload)
        while self._payload_bytes > self._payload_cap:
            _, evicted = self._payloads.popitem(last=False)
            self._payload_bytes -= len(evicted)

    def _record_arrival_locked(self) -> None:
        now = self._clock()
        self._arrivals.append(now)
        # prune here too, so the deque stays bounded when nothing reads counters
        self._prune_arrivals_locked(now)

    def _prune_arrivals_locked(self, now: float) -> None:
        while self._arrivals and now - self._arrivals[0] > 1.0:
            self._arrivals.popleft()

    def _counters_locked(self) -> dict[str, Any]:
        self._prune_arrivals_locked(self._clock())
        return {
            "received": self._valid + self._invalid,
            "valid": self._valid,
            "invalid": self._invalid,
            "last_error": self._last_error,
            "broker_error": self._broker_error,
            "rate_per_s": len(self._arrivals),
            "payloads_held": len(self._payloads),
        }
