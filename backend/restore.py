"""First-run backup restore, isolated from concurrent dashboard requests."""
from contextlib import contextmanager
from subprocess import CalledProcessError
from threading import Lock
from zipfile import BadZipFile

from fastapi import HTTPException, UploadFile

import portable_backup

RESTORE_PATH = "/api/onboarding/restore"
MAX_REQUEST_BYTES = portable_backup.MAX_ARCHIVE_BYTES + 1024 * 1024

# The local service runs in one process. Ordinary requests can still run together.
_guard = Lock()
_active = 0
_restoring = False


@contextmanager
def household_access(restoring):
    """Protect the pristine check and file replacement from concurrent readers and writers."""
    global _active, _restoring
    with _guard:
        allowed = not _restoring and (not restoring or not _active)
        if allowed:
            _active += 1
            _restoring = restoring
    try:
        yield allowed
    finally:
        if allowed:
            with _guard:
                _active -= 1
                _restoring = False


def restore_backup(backup: UploadFile, passphrase: str):
    """Only pass an encrypted stream to the portable restore service. Keep failures private."""
    if not backup.filename or not backup.filename.lower().endswith(".hfb") or not backup.size:
        raise HTTPException(400, "Choose an encrypted .hfb backup.")
    if backup.size > portable_backup.MAX_ARCHIVE_BYTES:
        raise HTTPException(400, "Choose a backup of 1 GiB or less.")
    try:
        portable_backup.restore_stream(backup.file, passphrase)
    except portable_backup.DestinationOccupied:
        raise HTTPException(409, "Restore requires an empty household and a matching or absent profile.") from None
    except (ValueError, BadZipFile, CalledProcessError):
        raise HTTPException(400, "Check the passphrase and choose a valid FiscalFreak backup.") from None
