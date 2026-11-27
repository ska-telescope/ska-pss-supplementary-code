# kafka/viewer/server/tests/test_viewer_sigproc.py
import struct

import pytest

from pss_candidate_viewer.sigproc import read_header

pytestmark = pytest.mark.unit


def _s(text):
    b = text.encode()
    return struct.pack("<i", len(b)) + b


def write_header(path, fields, data=b"\x00" * 16):
    """fields: list of (name, kind, value) with kind 'i', 'd' or 's'."""
    out = _s("HEADER_START")
    for name, kind, value in fields:
        out += _s(name)
        out += _s(value) if kind == "s" else struct.pack("<" + kind, value)
    out += _s("HEADER_END") + data
    path.write_bytes(out)


# the header cheetah_generator wrote for the stream test data
CHEETAH = [("fch1", "d", 1200.0), ("foff", "d", -0.3), ("nbits", "i", 8),
           ("nchans", "i", 1024), ("nifs", "i", 1), ("tsamp", "d", 0.001),
           ("tstart", "d", 61371.6)]


def test_reads_cheetah_header(tmp_path):
    p = tmp_path / "x.fil"
    write_header(p, CHEETAH)
    h = read_header(p)
    assert (h.nchans, h.nbits) == (1024, 8)
    assert h.fch1 == 1200.0 and h.foff == pytest.approx(-0.3) and h.tsamp == 0.001
    assert h.as_dict() == {"nchans": 1024, "fch1": 1200.0, "foff": h.foff,
                           "tsamp": 0.001, "nbits": 8}


def test_skips_string_fields(tmp_path):
    p = tmp_path / "x.fil"
    write_header(p, [("source_name", "s", "J0000+0000")] + CHEETAH)
    assert read_header(p).nchans == 1024


def test_missing_required_field(tmp_path):
    p = tmp_path / "x.fil"
    write_header(p, [f for f in CHEETAH if f[0] != "nchans"])
    with pytest.raises(ValueError, match="nchans"):
        read_header(p)


def test_unknown_keyword(tmp_path):
    p = tmp_path / "x.fil"
    write_header(p, [("mystery", "i", 1)] + CHEETAH)
    with pytest.raises(ValueError, match="mystery"):
        read_header(p)


def test_not_a_sigproc_file(tmp_path):
    p = tmp_path / "x.fil"
    p.write_bytes(b"this is not a filterbank file")
    with pytest.raises(ValueError, match="not a sigproc"):
        read_header(p)


def test_truncated_int_value(tmp_path):
    p = tmp_path / "x.fil"
    p.write_bytes(_s("HEADER_START") + _s("nchans") + b"\x01")
    with pytest.raises(ValueError, match="ended early"):
        read_header(p)


def test_truncated_keyword_string(tmp_path):
    p = tmp_path / "x.fil"
    p.write_bytes(_s("HEADER_START") + _s("nchans")[:6])
    with pytest.raises(ValueError, match="ended early"):
        read_header(p)
