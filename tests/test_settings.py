"""Check that the backend test process stays independent of local settings."""
import os
import subprocess
import sys

import pytest

import settings


def test_isolation_ignores_machine_configuration(tmp_path, monkeypatch, household_dir, example_profile):
    monkeypatch.setattr(settings, "ROOT", tmp_path)
    (tmp_path / ".env").write_text("malformed configuration", encoding="utf-8")

    assert settings.machine_settings() == {
        "DATA_DIR": str(household_dir), "FINANCE_PROFILE": str(example_profile),
    }


@pytest.mark.parametrize("key", ["DATA_DIR", "FINANCE_PROFILE"])
def test_isolation_requires_explicit_paths(monkeypatch, key):
    monkeypatch.delenv(key)
    with pytest.raises(KeyError, match=key):
        settings.machine_settings()


@pytest.mark.slow
def test_importing_monthly_does_not_open_a_profile(tmp_path):
    env = dict(os.environ, FINANCE_PROFILE=str(tmp_path / "missing.json"))
    result = subprocess.run(
        [sys.executable, "-B", "-c", "import monthly"], cwd=settings.ROOT, env=env,
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr
