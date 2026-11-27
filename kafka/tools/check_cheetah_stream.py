"""Check candidates streamed by cheetah against the AT4-2179 message contract.

Usage: python check_cheetah_stream.py [topic] [idle_s] [expected_count]

Reads every message on the topic with a fresh consumer group, so it always starts
at the earliest offset, and stops after `idle_s` seconds with no new messages.
Prints counts, keys, failures and one sample envelope. Exits 1 if any message fails
validation, none arrive, or the count differs from `expected_count` when given.
"""
import sys
import time
import uuid
from collections import Counter

from confluent_kafka import Consumer, KafkaError

from pss_sdp_consumer.contract import parse_value, validate

topic = sys.argv[1] if len(sys.argv) > 1 else "pss-single-pulse-candidates"
idle_s = float(sys.argv[2]) if len(sys.argv) > 2 else 20.0
expected = int(sys.argv[3]) if len(sys.argv) > 3 else None

c = Consumer({
    "bootstrap.servers": "localhost:9092",
    "group.id": f"stream-check-{uuid.uuid4().hex[:8]}",  # fresh group so we start at the earliest offset
    "auto.offset.reset": "earliest",
    "enable.auto.commit": False,
    "fetch.max.bytes": 4194304,
    "max.partition.fetch.bytes": 4194304,
})
c.subscribe([topic])

total = ok = 0
keys = Counter()
failures = Counter()
sample = None
offsets = []
last = time.monotonic()
while time.monotonic() - last < idle_s:
    m = c.poll(1.0)
    if m is None:
        continue
    if m.error():
        if m.error().code() != KafkaError._PARTITION_EOF:
            print("consumer error:", m.error())
        continue
    last = time.monotonic()
    total += 1
    offsets.append(m.offset())
    keys[(m.key() or b"").decode(errors="replace")] += 1
    try:
        env, payload = parse_value(m.value())
        validate(env, payload)
        ok += 1
        if sample is None:
            sample = (env, len(payload), len(m.value()))
    except Exception as e:  # report every failure class, keep going
        failures[f"{type(e).__name__}: {e}"] += 1
c.close()

print(f"messages: {total}  valid: {ok}")
if offsets:
    print(f"offsets: {min(offsets)}..{max(offsets)}")
print("keys:", dict(keys))
for f, n in failures.most_common(10):
    print(f"FAIL x{n}: {f}")
if sample:
    env, plen, vlen = sample
    print(f"sample: value {vlen} bytes, payload {plen} bytes")
    for k, v in env.items():
        print(f"  {k}: {v!r}"[:200])

passed = total > 0 and ok == total and (expected is None or total == expected)
if expected is not None and total != expected:
    print(f"expected {expected} messages, got {total}")
print("PASS" if passed else "FAIL")
sys.exit(0 if passed else 1)
