# kafka/viewer/server/tests/test_viewer_cli.py
import pytest

from pss_candidate_viewer import cli

pytestmark = pytest.mark.unit


def test_bad_filterbank_exits_before_starting(tmp_path, capsys, monkeypatch):
    started = []
    monkeypatch.setattr(cli, "KafkaSource", lambda *a, **k: started.append(1))
    bad = tmp_path / "bad.fil"
    bad.write_bytes(b"nope")
    assert cli.main(["--filterbank", str(bad)]) == 2
    assert "not a sigproc filterbank" in capsys.readouterr().err
    assert started == []


def test_missing_filterbank_exits(tmp_path, capsys):
    assert cli.main(["--filterbank", str(tmp_path / "missing.fil")]) == 2
    assert "missing.fil" in capsys.readouterr().err


def test_defaults():
    a = cli._parse_args([])
    assert a.bootstrap_servers == "localhost:9092"
    assert a.topic == "pss-single-pulse-candidates"
    assert a.port == 8000 and a.history == 20_000 and a.payload_cache_mb == 2048
    assert a.static_dir == cli.DEFAULT_STATIC_DIR
    assert cli.DEFAULT_STATIC_DIR.parts[-3:] == ("viewer", "web", "dist")


def test_history_below_one_rejected():
    with pytest.raises(SystemExit) as e:
        cli._parse_args(["--history", "0"])
    assert e.value.code == 2


def test_negative_payload_cache_rejected():
    with pytest.raises(SystemExit) as e:
        cli._parse_args(["--payload-cache-mb", "-1"])
    assert e.value.code == 2


def test_unknown_log_level_rejected():
    with pytest.raises(SystemExit) as e:
        cli._parse_args(["--log-level", "warn"])
    assert e.value.code == 2


def test_log_level_is_case_insensitive():
    assert cli._parse_args(["--log-level", "DEBUG"]).log_level == "debug"
