# Streaming cheetah candidates to the local Kafka broker

This test runs the real cheetah single pulse search (SPS) pipeline on a generated
filterbank file and streams every candidate through the `sps_kafka_stream` sink to
the broker in `kafka/infra/docker-compose.yaml`. It then reads the topic back
and checks every message against the AT4-2179 contract using `pss_sdp_consumer`.

It runs on the CPU only, so no GPU is needed. A full run takes about 15 to 25
minutes the first time (mostly the build) and under a minute after that.

## What you need

- Docker running, with the broker image `apache/kafka:3.7.0` available.
- A cheetah build image with librdkafka 2.16 or later in `/usr/local`. Either the
  local `ska-pss-cheetah:dev` image or the CI image
  `registry.gitlab.com/ska-telescope/pss/ska-pss-cheetah:ci-ubuntu22.04-grpc1.76.0-v1.2.0`
  works.
- Installed builds of panda and astrotypes that match cheetah `main`.
- A checkout of cheetah `main` (the Kafka sink landed with AT4-2394).
- The `pss-kafka` conda env with the consumer installed
  (`pip install -e kafka/consumer`, see `kafka/readme.md`).

Set these once per shell. Adjust the paths to your machine:

```bash
export SUPP=~/ska-pss-supplementary-code      # this repo
export CHEETAH_SRC=~/ska-pss-cheetah          # cheetah checkout on main
export DEPS=~/cheetah-deps                    # holds panda/install and astrotypes/install
export WORK=~/cheetah-stream-test             # build, data and output for this test
export IMG=ska-pss-cheetah:dev                # or the CI image above

mkdir -p $WORK/build $WORK/data $WORK/out
cp $SUPP/kafka/tools/cheetah_sps_kafka.xml $WORK/
```

## 1. Start the broker

```bash
docker compose -f $SUPP/kafka/infra/docker-compose.yaml up -d
docker ps --format '{{.Names}} {{.Status}}'
```

Wait until `pss-kafka` shows `(healthy)`. If it shows `(unhealthy)` while a build
is running, the health check is just timing out on a busy machine; check it again
once the build finishes.

The default topic only keeps messages for 60 seconds, which is too short to check
them comfortably. Create a dedicated topic with 10 minute retention:

```bash
docker exec pss-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --create --if-not-exists --topic pss-sps-stream-check --partitions 1 --replication-factor 1 \
  --config max.message.bytes=4194304 --config retention.ms=600000
```

## 2. Build the pipeline and generator

This builds only `cheetah_pipeline` and `cheetah_generator`, with Kafka on and
CUDA off:

```bash
docker run --rm -v $DEPS:/deps -v $CHEETAH_SRC:/src -v $WORK:/work \
  -w /work/build $IMG bash -c "
    cmake -DENABLE_KAFKA=true -DENABLE_CUDA=false -DCMAKE_BUILD_TYPE=release \
          -DPANDA_INSTALL_DIR=/deps/panda/install \
          -DASTROTYPES_INSTALL_DIR=/deps/astrotypes/install /src &&
    make -j\$(nproc) cheetah_pipeline cheetah_generator"
```

Check that the CMake output contains `Found RDKAFKA` and that the final lines are
`Built target cheetah_pipeline` and `Built target cheetah_generator`.

Do not mount the cheetah source read only: the build fetches googletest into the
source tree. If you use the CI image, it runs as root, so files in `$WORK` will
be owned by root afterwards.

## 3. Generate test data

This writes 16 chunks of 4096 samples, 1024 channels, 1 ms sampling, with one
bright dispersed pulse at DM 100 at the start of each chunk:

```bash
docker run --rm -v $WORK:/work $IMG bash -c "
  /work/build/cheetah/generators/cheetah_generator \
    -g gaussian_noise -g dispersed_pulse \
    --generators.dispersed_pulse.dm 100 \
    --generators.dispersed_pulse.signal_delta 10 \
    --chunks 16 --samples 4096 --sigproc.dir /work/data;
  mv /work/data/*.fil /work/data/dm100.fil"
ls -la $WORK/data
```

You should get a single file, `$WORK/data/dm100.fil`, of about 64 MB. The
generator exits with code 1 even when it succeeds, so the rename uses `;`
rather than `&&`. Clear out `$WORK/data` before generating again, or the
rename will fail with more than one file.

## 4. Run the pipeline against the broker

```bash
docker run --rm --network container:pss-kafka -v $WORK:/work $IMG bash -c "
  /work/build/cheetah/pipelines/search_pipeline/cheetah_pipeline \
    --config /work/cheetah_sps_kafka.xml -p SinglePulse -s sigproc" 2>&1 | tee $WORK/run.log
```

`--network container:pss-kafka` puts the pipeline on the broker container's
network, so `localhost:9092` in the config reaches the broker. Without it,
`localhost` would be the pipeline container itself.

The run takes about 10 seconds. Afterwards, check:

```bash
grep -E 'error|Kafka|%[0-9]' $WORK/run.log        # expect no output
docker exec pss-kafka /opt/kafka/bin/kafka-get-offsets.sh \
  --bootstrap-server localhost:9092 --topic pss-sps-stream-check
tail -n +2 $WORK/out/*.spccl | wc -l                # candidates written to file
```

The topic offset should have grown by the same number as the `.spccl` row count
(about 3300; the exact number varies because the noise is random).

## 5. Check the messages against the contract

```bash
conda activate pss-kafka
python $SUPP/kafka/tools/check_cheetah_stream.py pss-sps-stream-check 10 <count from step 4>
```

The script reads the whole topic with a fresh consumer group, decodes and
validates each message with `pss_sdp_consumer.contract`, and prints a summary
ending in `PASS` or `FAIL` (exit code 0 or 1). A passing run looks like this:

```
messages: 3316  valid: 3316
offsets: 0..3315
keys: {'pss-node-01:1': 3316}
sample: value 457054 bytes, payload 456704 bytes
  schema_version: 1
  ...
  candidate_type: 'single_pulse'
  payload_mode: 'inline'
  spccl: {'node_id': 'pss-node-01', 'beam_id': '1', 'mjd': 61371.607..., 'dm': 149.0, 'width': 2.0, 'snr': 9.31, 'label': 0}
PASS
```

If you run the pipeline more than once within 10 minutes, the topic holds every
run's messages. Either leave the count off, or delete and recreate the topic
between runs:

```bash
docker exec pss-kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --delete --topic pss-sps-stream-check
```

## 6. Check the search found the pulse

The strongest candidates should sit at DM 99 to 101:

```bash
tail -n +2 $WORK/out/*.spccl | sort -k4 -g -r | head -5
```

On 2026-11-27 the top candidate was DM 100, width 4 ms, S/N 261.

## Watching candidates live (optional)

The candidate viewer (`kafka/viewer/`, see its readme) shows candidates as they
arrive, with a waterfall per candidate. Start it before step 4, in Docker
alongside the broker:

```bash
export PSS_TOPIC=pss-sps-stream-check PSS_DATA_DIR=$WORK/data
export PSS_VIEWER_ARGS="--filterbank /data/dm100.fil --from-beginning"
docker compose -f $SUPP/kafka/infra/docker-compose.yaml --profile viewer up -d --build
```

Open http://localhost:8000, then run step 4.

## Things you will notice

- **Candidates at every DM.** No clustering or sifting is configured and the
  test pulse is very bright, so faint copies of it cross the 8 sigma threshold
  across the whole DM range. That is why the first message on the topic can be
  something like DM 149 at S/N 9.
- **`producer_id` is `kafka`.** It defaults to the host name, and the pipeline
  container shares the broker container's host name.
- **The key is always `pss-node-01:<beam id>`.** The node id is a placeholder in
  `BeamConfig.cpp` until it comes from configuration.
- **Messages are about 450 KB.** Each one carries 150 ms of filterbank data
  (`candidate_window` in the config), so a run pushes about 1.5 GB through the
  broker.

## Troubleshooting

**`no algorithm has been activated` and `dedispersion sample buffer size is too small`.**
The config asks for an algorithm that is not compiled in. Klotski (both ddtr and
spdt) is only built with NASM enabled; this guide uses the `cpu` algorithms,
which are always built. To use klotski, add `-DENABLE_NASM=true` to the cmake
command and set `<klotski><active>true</active></klotski>` in the config.

**`Kafka producer shutdown timed out with N messages pending`.**
The producer ran out of time to send its queue at shutdown and those messages
were lost. The default `shutdown_timeout_ms` (5 seconds) is too short for this
volume; the config here sets it to 120000.

**`Failed to acquire idempotence PID ... Coordinator load in progress`.**
Harmless right after the broker starts; the producer retries on its own.

**`could not open file '/work/data/dm100.fil'`, then `End of pipeline` with no candidates.**
The pipeline does not treat a missing input file as an error, and still exits
with code 0. Check step 3 produced `$WORK/data/dm100.fil`.

**No messages on the topic at all.**
Check the pipeline was started with `--network container:pss-kafka` and that the
broker container is called `pss-kafka` (`docker ps`).

## Tidy up

```bash
docker compose -f $SUPP/kafka/infra/docker-compose.yaml --profile viewer down -v   # -v removes the broker volume too
rm -rf $WORK      # if you do not want to keep the build
```
