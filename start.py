"""Start the local FiscalFreak dashboard, using this checkout's settings."""
import argparse
import os
import subprocess

from scripts.cli import PYTHON, ROOT, project_python, require_environment


def background():
    """Wait for the detached server to bind and report its own process ID."""
    options = {"start_new_session": True}
    if os.name == "nt":
        options = {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP}
    child = subprocess.Popen(
        [PYTHON, "-B", "serve_dashboard.py", "--background"], cwd=ROOT,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        text=True, **options,
    )
    # On Windows the venv launcher and the process serving requests have different PIDs.
    with child.stdout as stream:
        pid = stream.readline().strip()
    if not pid.isdecimal():
        raise SystemExit("Dashboard exited. Check the port or run start.py without --background.")
    print(f"Dashboard running in the background (PID {pid}).")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--background", action="store_true", help="Run without keeping this terminal open")
    args = parser.parse_args()
    require_environment()
    if not (ROOT / "frontend/dist/index.html").is_file():
        parser.error("The dashboard has not been built. Run setup.py first.")
    from settings import HOST, PORT

    print(f"FiscalFreak dashboard http://{HOST}:{PORT}/", flush=True)
    if args.background:
        background()
    else:
        project_python("serve_dashboard.py")


if __name__ == "__main__":
    main()
