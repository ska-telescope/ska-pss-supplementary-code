# kafka/viewer/server/pss_candidate_viewer/cli.py
"""pss-candidate-viewer: serve a live view of candidates on a Kafka topic."""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import uvicorn

from .app import create_app
from .sigproc import read_header
from .fetch import PayloadFetcher
from .source import KafkaSource
from .store import CandidateStore

# kafka/viewer/server/pss_candidate_viewer/cli.py -> kafka/viewer/web/dist
DEFAULT_STATIC_DIR = Path(__file__).resolve().parents[2] / "web" / "dist"

log = logging.getLogger("pss_candidate_viewer")


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="pss-candidate-viewer", description=__doc__)
    p.add_argument("--bootstrap-servers", default="localhost:9092")
    p.add_argument("--topic", default="pss-single-pulse-candidates")
    p.add_argument("--from-beginning", action="store_true",
                   help="replay what is already on the topic instead of starting at the newest; "
                        "use this if the topic may not exist yet when the viewer starts")
    p.add_argument("--filterbank", type=Path,
                   help="input .fil file; its header gives the waterfall's channels, "
                        "frequencies, sample time and bits")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--history", type=int, default=20_000,
                   help="number of recent candidates held for new browser tabs")
    # payloads are read back from Kafka when opened; this only keeps recently opened ones
    # (256 MB is about 550 cheetah payloads of about 457 KB)
    p.add_argument("--payload-cache-mb", type=int, default=256,
                   help="memory for recently opened payloads; others are read back from "
                        "Kafka when opened")
    p.add_argument("--static-dir", type=Path, default=DEFAULT_STATIC_DIR,
                   help="built front end (npm run build in kafka/viewer/web)")
    # checked here, so a level uvicorn would reject fails before the source starts
    p.add_argument("--log-level", type=str.lower, default="info",
                   choices=["critical", "error", "warning", "info", "debug"])
    args = p.parse_args(argv)
    # parser.error exits with code 2, like any other bad argument
    if args.history < 1:
        p.error("--history must be at least 1")
    if args.payload_cache_mb < 0:
        p.error("--payload-cache-mb must not be negative")
    return args


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    logging.basicConfig(level=args.log_level.upper(),
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    header = None
    if args.filterbank is not None:
        try:
            header = read_header(args.filterbank)  # fail now, not on the first waterfall
        except (OSError, ValueError) as e:
            print(f"pss-candidate-viewer: cannot use --filterbank: {e}", file=sys.stderr)
            return 2

    if not args.static_dir.is_dir():
        log.warning("front end not built (%s missing); run npm run build in kafka/viewer/web",
                    args.static_dir)

    store = CandidateStore(history=args.history,
                           payload_cache_bytes=args.payload_cache_mb * 1024 * 1024)
    source = KafkaSource(store, args.bootstrap_servers, args.topic,
                         from_beginning=args.from_beginning)
    source.start()
    log.info("reading %s from %s; open http://%s:%d", args.topic, args.bootstrap_servers,
             args.host, args.port)
    fetcher = PayloadFetcher(args.bootstrap_servers, args.topic)
    try:
        uvicorn.run(create_app(store, header, args.static_dir, fetcher=fetcher),
                    host=args.host, port=args.port, log_level=args.log_level)
    finally:
        source.stop()
        fetcher.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
