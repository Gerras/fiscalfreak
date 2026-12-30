"""Exercise the launchers with temporary paths and no real login registrations."""
from io import StringIO
import os
import subprocess
import sys
from unittest.mock import Mock, patch

import pytest

import backup
import restore
import setup
import start
from scripts import cli, windows_startup


def invoke(monkeypatch, module, *args):
    monkeypatch.setattr(sys, "argv", [module.__file__, *args])
    module.main()


def test_setup_preserves_existing_settings_and_uses_checkout_for_build(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    template = tmp_path / ".env.example"
    template.write_text("APP_PORT=8765\n")
    (tmp_path / ".git").touch()  # A linked worktree has a file here.
    monkeypatch.setattr(setup, "ROOT", tmp_path)
    monkeypatch.setattr(setup, "PYTHON", tmp_path / "missing")
    monkeypatch.setattr(setup.shutil, "which", lambda name: "npm")

    with patch.object(setup, "run") as run, patch.object(setup, "project_python") as python:
        invoke(monkeypatch, setup)
        assert env.read_bytes() == template.read_bytes()
        python.assert_called_with("scripts/initialize.py")
        run.assert_any_call(sys.executable, "-m", "venv", cli.VENV)
        run.assert_any_call("npm", "run", "build", cwd=tmp_path / "frontend")
        run.assert_any_call("git", "config", "--local", "core.hooksPath", ".githooks")

        env.write_text("APP_PORT=9010\n")
        invoke(monkeypatch, setup, "--demo")
        assert env.read_text() == "APP_PORT=9010\n"
        python.assert_called_with("finance_db.py", "seed-demo")


@pytest.mark.parametrize("args, message", [
    pytest.param(("--restore-from", "missing.hfb"), "Choose an existing .hfb backup",
                 id="missing-archive"),
    pytest.param(("--demo", "--restore-from", "x.hfb"), "not allowed with argument",
                 id="conflicting-modes"),
])
def test_invalid_setup_modes_fail_before_installing(tmp_path, monkeypatch, capsys, args, message):
    monkeypatch.chdir(tmp_path)
    with patch.object(setup, "install") as install, pytest.raises(SystemExit) as error:
        invoke(monkeypatch, setup, *args)

    assert error.value.code == 2
    assert message in capsys.readouterr().err
    install.assert_not_called()


def test_backup_without_path_uses_default_destination(monkeypatch):
    with patch.object(cli, "run") as run:
        invoke(monkeypatch, backup)
    run.assert_called_once_with(cli.PYTHON, "-B", "portable_backup.py")


def test_relative_backup_path_follows_caller(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    archive = tmp_path / "file with spaces.hfb"
    with patch.object(cli, "run") as run:
        invoke(monkeypatch, backup, archive.name)
    run.assert_called_once_with(cli.PYTHON, "-B", "portable_backup.py", archive)


@pytest.mark.parametrize("module, options", [
    pytest.param(restore, (), id="restore"),
    pytest.param(setup, ("--restore-from",), id="setup"),
])
def test_relative_restore_path_follows_caller(tmp_path, monkeypatch, module, options):
    monkeypatch.chdir(tmp_path)
    archive = tmp_path / "file with spaces.hfb"
    archive.touch()
    with patch.object(cli, "run") as run, patch.object(setup, "install"):
        invoke(monkeypatch, module, *options, archive.name)
    run.assert_called_once_with(cli.PYTHON, "-B", "finance_db.py", "restore", archive)


def test_restore_prompts_for_a_path_when_omitted(tmp_path, monkeypatch):
    archive = tmp_path / "portable backup.hfb"
    archive.touch()
    monkeypatch.setattr("builtins.input", lambda prompt: f'"{archive}"')
    with patch.object(cli, "run") as run:
        invoke(monkeypatch, restore)
    run.assert_called_once_with(cli.PYTHON, "-B", "finance_db.py", "restore", archive)


def test_command_failure_propagates_exit_code():
    failure = subprocess.CalledProcessError(3, "step")
    with patch.object(subprocess, "run", side_effect=failure), pytest.raises(SystemExit) as error:
        cli.run("step")
    assert error.value.code == 3


def test_background_waits_for_real_server_pid(capsys):
    with patch.object(subprocess, "Popen") as launch:
        launch.return_value.stdout = StringIO("1234\n")
        start.background()

    assert "PID 1234" in capsys.readouterr().out
    if os.name == "nt":
        assert launch.call_args.kwargs["creationflags"] & subprocess.CREATE_NO_WINDOW
    else:
        assert launch.call_args.kwargs["start_new_session"]


def test_background_detects_failed_bind():
    with patch.object(subprocess, "Popen") as launch:
        launch.return_value.stdout = StringIO("")
        with pytest.raises(SystemExit, match="Dashboard exited"):
            start.background()


def test_shortcut_preserves_existing_login_entry(tmp_path):
    shell = Mock()
    shell.SpecialFolders.return_value = str(tmp_path)
    windows_startup.create_shortcut(shell)
    shortcut = shell.CreateShortcut.return_value
    assert "serve_dashboard.py" in shortcut.Arguments
    assert shortcut.TargetPath.endswith("pythonw.exe")
    shortcut.Save.assert_called_once()

    (tmp_path / "FiscalFreak.lnk").touch()
    with pytest.raises(SystemExit, match="already exists"):
        windows_startup.create_shortcut(shell)
    shortcut.Save.assert_called_once()
