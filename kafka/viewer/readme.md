# Candidate viewer

A small web app that shows PSS single pulse candidates as they arrive on a
Kafka topic. It is a development and demo aid for checking what cheetah
streams, not an SDP component.

- **Live tab:** counts, a DM against time plot (colour and size by S/N) and a
  table of every candidate held, 200 per page. Click a column heading to sort
  by it (again to reverse); sorting by S/N puts the real pulses at the top. A
  minimum S/N box filters both the plot and the table. Click a point or a row
  to open it.
- **Candidate tab:** the candidate's envelope and SPCCL fields, its Kafka key,
  partition and offset, and a waterfall of the
  candidate's payload (frequency against time).

Every message is checked with `pss_sdp_consumer.contract`, the same code as
the real consumer. Messages that fail are counted as invalid and the last
error is shown; they never stop the stream.

The viewer reads with its own fresh consumer group each time it starts, so it
never takes offsets away from the real consumer.

## Run in Docker

The viewer is a service in the broker's compose file, behind the `viewer`
profile, so a plain `docker compose up -d` still starts only the broker. From
the repo root:

```bash
export PSS_TOPIC=pss-sps-stream-check                 # default pss-single-pulse-candidates
export PSS_DATA_DIR=$WORK/data                        # host folder with the .fil file, mounted at /data
export PSS_VIEWER_ARGS="--filterbank /data/dm100.fil" # any other options, e.g. --from-beginning
docker compose -f kafka/infra/docker-compose.yaml --profile viewer up -d --build
```

Then open http://localhost:8000. The image is built from `kafka/viewer/Dockerfile`
(front end built with Node, served by the Python back end). Inside the compose
network the viewer reads from the broker's internal listener, `kafka:29092`;
`localhost:9092` is unchanged for everything on the host.

Logs: `docker logs -f pss-candidate-viewer`. Take everything down, including
the broker's volume, with:

```bash
docker compose -f kafka/infra/docker-compose.yaml --profile viewer down -v
```

## Install (to run on the host instead)

Python back end, in the `pss-kafka` conda env (which already has
`pss_sdp_consumer` installed from `kafka/consumer`):

```bash
conda activate pss-kafka
pip install -e "kafka/viewer/server[dev]"
```

Front end (Node 22):

```bash
cd kafka/viewer/web
npm install
npm run build
```

`web/.npmrc` sets `legacy-peer-deps`, because npm 10 crashes resolving
Vitest 4's optional peer packages. Installing from the lock file works either
way; the setting matters when dependencies change.

## Run

```bash
pss-candidate-viewer --topic pss-sps-stream-check --filterbank path/to/input.fil
```

Then open http://localhost:8000.

| Option | Default | Meaning |
|---|---|---|
| `--bootstrap-servers` | `localhost:9092` | Kafka broker |
| `--topic` | `pss-single-pulse-candidates` | topic to read |
| `--from-beginning` | off | replay what is already on the topic. Also use it if the topic may not exist yet when the viewer starts; otherwise the first few seconds of candidates are skipped |
| `--filterbank` | none | the `.fil` file the pipeline read. Without it there are no waterfalls |
| `--host`, `--port` | `127.0.0.1`, `8000` | where to serve the page |
| `--history` | `20000` | candidates the server keeps for newly opened tabs (the page itself shows at most 20000) |
| `--payload-cache-mb` | `2048` | memory for payloads (waterfalls). 2 GB holds about 4500 cheetah payloads, a whole test run. Once full, the oldest candidates lose their waterfall |
| `--static-dir` | `kafka/viewer/web/dist` | built front end |
| `--log-level` | `info` | `critical`, `error`, `warning`, `info` or `debug` |

## Using it with the cheetah stream test

Follow `kafka/docs/cheetah-to-broker-stream-test.md` up to step 3, then:

1. Start the viewer against the test topic and data:
   ```bash
   pss-candidate-viewer --topic pss-sps-stream-check --filterbank $WORK/data/dm100.fil
   ```
2. Open http://localhost:8000.
3. Run step 4 of the guide (the pipeline). Candidates appear over about 20
   seconds; the viewer reads the 1.5 GB of payloads more slowly than cheetah
   writes them.
4. The bright points at DM 100 are the injected pulses. Click one, then look
   at the waterfall: at 16 channels per row there is a clear curved sweep,
   earliest at the top (1200 MHz).

## About the waterfall

Cheetah's payload is the candidate's raw time-frequency cutout: time
outermost, frequency innermost, in the pipeline's own sample type, with no
header. It is not dedispersed, which is why the pulse shows as a sweep.

Because there is no header, the viewer takes the channel count, frequencies,
sample time and bits per sample from the `--filterbank` file. Use the file the
pipeline actually read, or the image will be wrong (or refused, if the payload
size does not divide into whole spectra). Only 8 and 32 bit samples can be
drawn.

This differs from AT4-2179 section 4, which describes a sigproc header,
float32 samples and dedispersed data.

Single pixels are mostly noise, so the "channels per row" control averages
adjacent channels; 16 is a good start for 1024 channels.

## Front end development

With the server running on port 8000:

```bash
cd kafka/viewer/web
npm run dev
```

Open the address Vite prints (usually http://localhost:5173). `/ws` and
`/api` are forwarded to port 8000, and changes reload straight away.

## Tests

```bash
cd kafka
pytest viewer/server/tests -m unit           # no broker needed
pytest viewer/server/tests -m integration    # needs the compose broker on localhost:9092
cd viewer/web && npm test
```

The integration tests create uniquely named topics on the broker each run.
