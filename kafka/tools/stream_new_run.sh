#!/usr/bin/env bash
# Regenerate the test filterbank, reset the topic and the candidate viewer, then stream a
# fresh cheetah single pulse run into the compose broker.
#
# Usage: stream_new_run.sh [--dm N] [--samples N] [--chunks N] [--width S] [--delta N] [--rfi NAME] [--keep-topic]
#   --dm        pulse DM (default 100)
#   --samples   samples per chunk, so pulse spacing = samples x 1 ms (default 4096)
#   --chunks    number of chunks, one pulse each (default 16)
#   --width     pulse width in seconds (default 0.003)
#   --delta     pulse amplitude added to each channel, 1 to 255 (default 255, saturated,
#               S/N ~270); 8 gives S/N ~17. Below 255 needs cheetah's dispersed_pulse
#               signal_delta fix, otherwise the generator ignores it and saturates
#   --rfi       also add an RFI generator, e.g. RfiScenario1
#   --keep-topic  append to the topic instead of emptying it first
#
# Needs: pss-kafka and pss-candidate-viewer running (docker compose --profile viewer up -d),
# and $WORK set up as in kafka/docs/cheetah-to-broker-stream-test.md: cheetah_pipeline and
# cheetah_generator built in $WORK/build (or set BUILD), cheetah_sps_kafka.xml in $WORK.
set -euo pipefail

IMG=${IMG:-ska-pss-cheetah:dev}
TOPIC=${TOPIC:-pss-sps-stream-check}

DM=100 SAMPLES=4096 CHUNKS=16 WIDTH=0.003 DELTA=255 RFI="" KEEP_TOPIC=0
while [[ $# -gt 0 ]]; do
  case $1 in
    --dm) DM=$2; shift 2 ;;
    --samples) SAMPLES=$2; shift 2 ;;
    --chunks) CHUNKS=$2; shift 2 ;;
    --width) WIDTH=$2; shift 2 ;;
    --delta) DELTA=$2; shift 2 ;;
    --rfi) RFI=$2; shift 2 ;;
    --keep-topic) KEEP_TOPIC=1; shift ;;
    -h|--help) sed -n 2,18p "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 1 ;;
  esac
done

[[ -n ${WORK:-} ]] || { echo "set WORK to the folder from kafka/docs/cheetah-to-broker-stream-test.md" >&2; exit 1; }
RUN=$WORK
BUILD=${BUILD:-$RUN/build}

for c in pss-kafka pss-candidate-viewer; do
  docker ps --format '{{.Names}}' | grep -qx "$c" || { echo "$c is not running" >&2; exit 1; }
done

kafka_topics() { docker exec pss-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 "$@"; }

echo "== generating: DM $DM, $CHUNKS chunks of $SAMPLES samples, width ${WIDTH}s, delta $DELTA${RFI:+, $RFI}"
mkdir -p "$RUN/data" "$RUN/out"
# the generator names its own output, so data/ must hold only the new file before the rename;
# the previous filterbank is not kept
rm -f "$RUN"/data/*.fil
docker run --rm -v "$RUN:/work" -v "$BUILD:/build" "$IMG" bash -c "
  /build/cheetah/generators/cheetah_generator -g gaussian_noise -g dispersed_pulse ${RFI:+-g $RFI} \
    --generators.dispersed_pulse.dm $DM --generators.dispersed_pulse.pulse_width $WIDTH \
    --generators.dispersed_pulse.signal_delta $DELTA \
    --chunks $CHUNKS --samples $SAMPLES --sigproc.dir /work/data > /work/generator.log 2>&1
  # the generator exits 1 even on success, so check for the file instead
  mv /work/data/*.fil /work/data/dm100.fil" > /dev/null
ls -la "$RUN/data/dm100.fil"

if [[ $KEEP_TOPIC -eq 0 ]]; then
  echo "== emptying topic $TOPIC"
  kafka_topics --delete --topic "$TOPIC" > /dev/null 2>&1 || true
  sleep 2
fi
# an hour of retention, rather than the broker's 60 s default for auto-created topics
kafka_topics --create --if-not-exists --topic "$TOPIC" --partitions 1 --replication-factor 1 \
  --config max.message.bytes=4194304 --config retention.ms=3600000 > /dev/null

echo "== restarting the viewer (clears its history and re-reads the new .fil header)"
docker restart pss-candidate-viewer > /dev/null

echo "== running cheetah"
docker run --rm --network container:pss-kafka -v "$RUN:/work" -v "$BUILD:/build" "$IMG" bash -c "
  /build/cheetah/pipelines/search_pipeline/cheetah_pipeline \
    --config /work/cheetah_sps_kafka.xml -p SinglePulse -s sigproc" > "$RUN/run.log" 2>&1

if grep -qE 'error|%[0-9]' "$RUN/run.log"; then
  echo "cheetah reported problems, see $RUN/run.log:" >&2
  grep -E 'error|%[0-9]' "$RUN/run.log" | head >&2
fi
docker exec pss-kafka /opt/kafka/bin/kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic "$TOPIC"
echo "== top candidates (MJD, DM, width ms, S/N):"
tail -qn +2 "$(ls -t "$RUN"/out/*.spccl | head -1)" | sort -k4 -g -r | head -3 || true  # head closing early trips pipefail
echo "done: open http://localhost:8000"
