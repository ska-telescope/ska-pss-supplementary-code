# Candidate viewer

A small web app that shows PSS single pulse candidates as they arrive on a
Kafka topic. It is a development and demo aid for checking what cheetah
streams, not an SDP component.

- **Live tab:**
  - counts;
  - three summary panels as in PRESTO's single pulse search plots: number
    against S/N, number against DM, and S/N against DM;
  - a DM against time plot (colour and size by S/N);
  - candidate MJD against the time cheetah sent each message, which shows
    whether candidates are streamed in order and how they are batched;
  - a table of every candidate held, 200 per page. Click a column heading to
    sort by it (again to reverse); sorting by S/N puts the real pulses at the
    top.

  The minimum S/N box filters everything. Clicking a bar in either histogram
  narrows the DM against time and MJD against send time plots and the table to
  that bin (the three summary panels keep showing everything, with the chosen
  bin in red); an S/N bin and a DM bin combine.
  Click the red bar or its chip to drop that bin, or **Reset filters** to
  clear them all. Click a point in any scatter plot, or a row, to open it.
- **Candidate tab:** the candidate's envelope and SPCCL fields, its Kafka key,
  partition and offset, a waterfall of the candidate's payload (frequency
  against time), and S/N against DM for every candidate within a time window
  of it (highest S/N at each DM). A real dispersed pulse peaks at its DM; RFI
  peaks at DM 0. Click a point on that curve to open that candidate.
- **Bow tie tab:** the payload dedispersed over trial DMs from 0 to twice the
  candidate's DM (0 to 50 when its DM is missing or not positive), as a DM
  against time image centred on the pulse. A real pulse shows as a bow tie
  crossing at its DM.

Every message is checked with `pss_sdp_consumer.contract`, the same code as
the real consumer. Messages that fail are counted as invalid and the last
error is shown; they never stop the stream.

The viewer reads with its own fresh consumer group each time it starts, so it
never takes offsets away from the real consumer.

## Quick start (Docker)

The viewer runs as a container next to the broker. You need the cheetah
pipeline build and the generated test data from
`kafka/docs/cheetah-to-broker-stream-test.md` (steps 2 and 3); `$WORK` below
is the same folder as in that guide. Run everything from the repo root.

1. Start the broker and the viewer:

   ```bash
   export PSS_TOPIC=pss-sps-stream-check
   export PSS_DATA_DIR=$WORK/data
   export PSS_VIEWER_ARGS="--filterbank /data/dm100.fil --from-beginning"
   docker compose -f kafka/infra/docker-compose.yaml --profile viewer up -d --build
   ```

   `--from-beginning` matters here: the topic does not exist until cheetah
   creates it, and without the flag the viewer skips the first few seconds of
   candidates.

2. Open http://localhost:8000 in your browser. On WSL, Docker Desktop forwards
   the port, so the Windows browser can use localhost. The page stays empty
   until candidates arrive.

3. Run cheetah into the broker:

   ```bash
   docker run --rm --network container:pss-kafka \
     -v $WORK:/work ska-pss-cheetah:dev bash -c \
     "/work/build/cheetah/pipelines/search_pipeline/cheetah_pipeline \
        --config /work/cheetah_sps_kafka.xml -p SinglePulse -s sigproc"
   ```

   Candidates appear over about 20 seconds; the viewer reads the 1.5 GB of
   messages more slowly than cheetah writes them. Payloads are not kept: opening a
   candidate reads its payload back from the topic.

4. Find the injected pulses: click the **S/N** heading, or set **Minimum S/N**
   to about 100. The bright points at DM 100 are the pulses. Click one to open
   it; at 16 channels per row the waterfall shows a clear curved sweep,
   earliest at the top (1200 MHz). Below it, the S/N against DM curve peaks at
   DM 100, and the **Bow tie** tab shows the pulse dedispersed into an X
   crossing at DM 100. On the Live tab, the number against DM and S/N against
   DM panels spike at DM 99 to 101.

   Running cheetah again sends the same candidates, because it searches the
   same `dm100.fil`. For a fresh run, `kafka/tools/stream_new_run.sh`
   regenerates the filterbank, empties the topic, restarts the viewer and runs
   cheetah again:

   ```bash
   kafka/tools/stream_new_run.sh                  # new noise, pulse at DM 100
   kafka/tools/stream_new_run.sh --dm 60 --samples 2048
   kafka/tools/stream_new_run.sh --delta 8        # faint pulses, S/N about 17
   kafka/tools/stream_new_run.sh --help           # all options
   ```

   Set `BUILD` if your cheetah build is not in `$WORK/build`. Only one run at
   a time: two runs share `$WORK/data` and the topic.

5. When you are done, take everything down, including the broker's volume:

   ```bash
   docker compose -f kafka/infra/docker-compose.yaml --profile viewer down -v
   ```

Logs: `docker logs -f pss-candidate-viewer`. After changing viewer code, the
`--build` in step 1 rebuilds the image (`kafka/viewer/Dockerfile`: front end
built with Node, served by the Python back end).

Inside the compose network the viewer reads from the broker's internal
listener, `kafka:29092`; `localhost:9092` is unchanged for everything on the
host. A plain `docker compose up -d`, without `--profile viewer`, still starts
only the broker.

## Options

In Docker, compose sets `--bootstrap-servers`, `--topic` (from `PSS_TOPIC`),
`--host` and `--static-dir`; put anything else in `PSS_VIEWER_ARGS`. Paths
given to the viewer are inside the container, so the `.fil` file is under
`/data` (the folder `PSS_DATA_DIR` points at).

| Option | Default | Meaning |
|---|---|---|
| `--bootstrap-servers` | `localhost:9092` | Kafka broker |
| `--topic` | `pss-single-pulse-candidates` | topic to read |
| `--from-beginning` | off | replay what is already on the topic. Also use it if the topic may not exist yet when the viewer starts; otherwise the first few seconds of candidates are skipped |
| `--filterbank` | none | the `.fil` file the pipeline read. Without it there are no waterfalls or bow ties |
| `--host`, `--port` | `127.0.0.1`, `8000` | where to serve the page |
| `--history` | `20000` | candidates the server keeps for newly opened tabs (the page itself shows at most 20000) |
| `--payload-cache-mb` | `256` | memory for recently opened payloads. The viewer keeps only each candidate's partition and offset and reads the payload back from Kafka when you open it, so every candidate still on the topic has a waterfall. Once the topic's retention removes a message, its candidate says so instead |
| `--static-dir` | `kafka/viewer/web/dist` | built front end |
| `--log-level` | `info` | `critical`, `error`, `warning`, `info` or `debug` |

## Running on the host instead

Useful when working on the viewer itself. Start just the broker
(`docker compose -f kafka/infra/docker-compose.yaml up -d`), then install the
Python back end into the `pss-kafka` conda env (which already has
`pss_sdp_consumer` installed from `kafka/consumer`) and build the front end
with Node 22:

```bash
conda activate pss-kafka
pip install -e "kafka/viewer/server[dev]"
(cd kafka/viewer/web && npm install && npm run build)
pss-candidate-viewer --topic pss-sps-stream-check --filterbank $WORK/data/dm100.fil --from-beginning
```

Then follow steps 2 to 5 above. `web/.npmrc` sets `legacy-peer-deps`, because
npm 10 crashes resolving Vitest 4's optional peer packages. Installing from
the lock file works either way; the setting matters when dependencies change.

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

## About the bow tie

The bow tie is computed in the browser from the same payload and
`--filterbank` header as the waterfall. Each channel has its median removed
and is divided by its spread (MAD), then for every trial DM the channels are
summed at their dispersion delays (relative to the top of the band, using
cheetah's dispersion constant) and divided by the square root of the number
of channels used, so values read as approximate S/N.

Cheetah's payload runs from `ms_before` before the candidate to `ms_after`
after the end of its dispersion sweep (by default 50 ms and 100 ms), so at
the candidate's own DM the whole band is inside it. Trial DMs above the
candidate's have a longer sweep than the payload, and times near the edges
reach before its start or past its end. Channels that fall outside the
payload are left out and those pixels are shaded grey; hovering shows the
percentage of channels used. Areas with no channels at all are plain grey.

The image is centred on the brightest pixel in the row nearest the
candidate's DM, so a strong RFI spike in that row could pull the centre off.
Higher trial DMs place the pulse earlier, so the upper wing of the bow tie is
to the left of the pulse and the lower wing to the right. Times are relative
to the pulse's arrival at the top of the band. The "time samples per column"
control averages adjacent samples, which helps with wide pulses.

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
