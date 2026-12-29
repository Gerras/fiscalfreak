"""Exercise the launchers with temporary paths and no real login registrations."""
from contextlib import chdir, redirect_stderr, redirect_stdout
from io import StringIO
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, call, patch

import backup
import restore
import setup
import start
from scripts import cli, windows_startup


class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.output = self.enterContext(redirect_stdout(StringIO()))

    def invoke(self, module, *args):
        with patch.object(sys, "argv", [module.__file__, *args]):
            module.main()

    def test_setup_preserves_existing_settings_and_uses_checkout_for_build(self):
        env = self.folder / ".env"
        template = self.folder / ".env.example"
        template.write_text("APP_PORT=8765\n")
        (self.folder / ".git").touch()  # A linked worktree has a file here.
        with (patch.object(setup, "ROOT", self.folder),
              patch.object(setup, "PYTHON", self.folder / "missing"),
              patch.object(setup.shutil, "which", return_value="npm"),
              patch.object(setup, "run") as run,
              patch.object(setup, "project_python") as python):
            self.invoke(setup)
            self.assertEqual(env.read_bytes(), template.read_bytes())
            self.assertEqual(python.call_args, call("scripts/initialize.py"))
            run.assert_any_call(sys.executable, "-m", "venv", cli.VENV)
            run.assert_any_call("npm", "run", "build", cwd=self.folder / "frontend")
            run.assert_any_call("git", "config", "--local", "core.hooksPath", ".githooks")
            env.write_text("APP_PORT=9010\n")
            self.invoke(setup, "--demo")
            self.assertEqual(env.read_text(), "APP_PORT=9010\n")
            self.assertEqual(python.call_args, call("finance_db.py", "seed-demo"))

    def test_invalid_setup_modes_fail_before_installing(self):
        with patch.object(setup, "install") as install, redirect_stderr(StringIO()):
            for args in (("--restore-from", "missing.hfb"), ("--demo", "--restore-from", "x.hfb")):
                with self.assertRaises(SystemExit) as error:
                    self.invoke(setup, *args)
                self.assertEqual(error.exception.code, 2)
            install.assert_not_called()

    def test_relative_archive_paths_follow_caller_and_default_backup_uses_private_folder(self):
        archive = self.folder / "file with spaces.hfb"
        with chdir(self.folder), patch.object(cli, "run") as run, patch.object(setup, "install"):
            self.invoke(backup)
            run.assert_called_with(cli.PYTHON, "-B", "portable_backup.py")
            self.invoke(backup, archive.name)
            run.assert_called_with(cli.PYTHON, "-B", "portable_backup.py", archive)
            archive.touch()
            for module, args in ((restore, (archive.name,)), (setup, ("--restore-from", archive.name))):
                run.reset_mock()
                self.invoke(module, *args)
                run.assert_called_once_with(cli.PYTHON, "-B", "finance_db.py", "restore", archive)

    def test_restore_prompts_for_a_path_when_omitted(self):
        archive = self.folder / "portable backup.hfb"
        archive.touch()
        with patch("builtins.input", return_value=f'"{archive}"'), patch.object(cli, "run") as run:
            self.invoke(restore)
            run.assert_called_once_with(cli.PYTHON, "-B", "finance_db.py", "restore", archive)

    def test_command_failure_propagates_exit_code(self):
        with patch.object(subprocess, "run", side_effect=subprocess.CalledProcessError(3, "step")):
            with self.assertRaises(SystemExit) as error:
                cli.run("step")
            self.assertEqual(error.exception.code, 3)

    def test_background_waits_for_real_server_pid_and_detects_failed_bind(self):
        with patch.object(subprocess, "Popen") as launch:
            launch.return_value.stdout = StringIO("1234\n")
            start.background()
            self.assertIn("PID 1234", self.output.getvalue())
            if os.name == "nt":
                self.assertTrue(launch.call_args.kwargs["creationflags"] & subprocess.CREATE_NO_WINDOW)
            else:
                self.assertTrue(launch.call_args.kwargs["start_new_session"])
            launch.return_value.stdout = StringIO("")
            with self.assertRaisesRegex(SystemExit, "Dashboard exited"):
                start.background()

    def test_shortcut_preserves_existing_login_entry(self):
        shell = Mock()
        shell.SpecialFolders.return_value = str(self.folder)
        windows_startup.create_shortcut(shell)
        shortcut = shell.CreateShortcut.return_value
        self.assertIn("serve_dashboard.py", shortcut.Arguments)
        self.assertTrue(shortcut.TargetPath.endswith("pythonw.exe"))
        shortcut.Save.assert_called_once()
        (self.folder / "FiscalFreak.lnk").touch()
        with self.assertRaisesRegex(SystemExit, "already exists"):
            windows_startup.create_shortcut(shell)
        shortcut.Save.assert_called_once()
