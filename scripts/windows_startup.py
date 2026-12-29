"""Create the optional per-user Windows shortcut from the project environment."""
from pathlib import Path

from scripts.cli import PYTHON, ROOT


def create_shortcut(shell):
    link = Path(shell.SpecialFolders("Startup")) / "FiscalFreak.lnk"
    if link.exists():
        raise SystemExit(f"Startup shortcut already exists at {link}")
    shortcut = shell.CreateShortcut(str(link))
    shortcut.TargetPath = str(PYTHON.with_name("pythonw.exe"))
    shortcut.Arguments = f'-B "{ROOT / "serve_dashboard.py"}"'
    shortcut.WorkingDirectory = str(ROOT)
    shortcut.WindowStyle = 7
    shortcut.Save()
    print(f"Created {link}")


if __name__ == "__main__":
    from win32com.client import Dispatch

    create_shortcut(Dispatch("WScript.Shell"))
