# kafka/viewer/server/pss_candidate_viewer/sigproc.py
"""Read the fields the waterfall needs from a sigproc filterbank header."""
from __future__ import annotations

import struct
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import BinaryIO

_INT_KEYS = {"telescope_id", "machine_id", "data_type", "barycentric", "pulsarcentric",
             "nbits", "nsamples", "nchans", "nifs", "nbeams", "ibeam"}
_DOUBLE_KEYS = {"tstart", "tsamp", "fch1", "foff", "refdm", "az_start", "za_start",
                "src_raj", "src_dej", "period"}
_STRING_KEYS = {"source_name", "rawdatafile"}
_REQUIRED = ("nchans", "fch1", "foff", "tsamp", "nbits")


@dataclass(frozen=True)
class FilterbankHeader:
    nchans: int
    fch1: float
    foff: float
    tsamp: float
    nbits: int

    def as_dict(self) -> dict:
        return asdict(self)


def _read_string(f: BinaryIO) -> str:
    raw = f.read(4)
    if len(raw) != 4:
        raise ValueError("header ended early")
    (n,) = struct.unpack("<i", raw)
    # sigproc keywords are short; anything else means this is not a header
    if not 1 <= n <= 80:
        raise ValueError(f"bad header string length {n}")
    return f.read(n).decode("ascii", errors="replace")


def read_header(path: str | Path) -> FilterbankHeader:
    with open(path, "rb") as f:
        try:
            start = _read_string(f)
        except ValueError:
            start = None
        if start != "HEADER_START":
            raise ValueError(f"{path} is not a sigproc filterbank file")
        fields: dict = {}
        while True:
            key = _read_string(f)
            if key == "HEADER_END":
                break
            if key in _INT_KEYS:
                (fields[key],) = struct.unpack("<i", f.read(4))
            elif key in _DOUBLE_KEYS:
                (fields[key],) = struct.unpack("<d", f.read(8))
            elif key in _STRING_KEYS:
                fields[key] = _read_string(f)
            else:
                raise ValueError(f"unknown sigproc header keyword {key!r} in {path}")
    missing = [k for k in _REQUIRED if k not in fields]
    if missing:
        raise ValueError(f"{path} header is missing {', '.join(missing)}")
    return FilterbankHeader(**{k: fields[k] for k in _REQUIRED})
