"""Recoverable coordination of a confirmed filesystem removal and the shelf index."""

from __future__ import annotations

import os
import re
import shutil
import sqlite3
import stat
from pathlib import Path
from uuid import uuid4


def reconcile_removals(conn: sqlite3.Connection) -> None:
    """Caller holds the index write lock. Recover the last interrupted operation."""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS removal (token TEXT PRIMARY KEY, original TEXT, "
        "device TEXT, inode TEXT, committed INTEGER)"
    )
    for token, original, device, inode, committed in conn.execute(
        "SELECT token, original, device, inode, committed FROM removal"
    ).fetchall():
        # An unreadable decision is not consent to remove or restore the staged file.
        if (
            not isinstance(token, str)
            or not re.fullmatch("[a-f0-9]{32}", token)
            or not isinstance(original, str)
            or committed not in (0, 1)
        ):
            raise ValueError("Invalid removal journal")
        source = Path(original)
        if not source.is_absolute() or not source.name:
            raise ValueError("Invalid removal journal")
        stage = source.with_name(".folio-removing-" + token)
        try:
            info = stage.lstat()
        except FileNotFoundError:
            # The crash preceded staging or followed successful cleanup.
            pass
        else:
            if stage.resolve() != stage or (str(info.st_dev), str(info.st_ino)) != (device, inode):
                raise OSError("The staged source changed")
            if not committed:
                if os.path.lexists(source):
                    raise OSError("Cannot restore over a new document")
                stage.rename(source)
            else:
                # A viewer may still hold a file open on Windows. Leave the
                # intent for the next index operation without blocking reads.
                try:
                    if stat.S_ISDIR(info.st_mode):
                        shutil.rmtree(stage)
                    elif stat.S_ISREG(info.st_mode):
                        stage.unlink()
                    else:
                        raise ValueError("Unexpected staged source type")
                except OSError:
                    continue
        conn.execute("DELETE FROM removal WHERE token = ?", (token,))


def remove_and_commit(
    conn: sqlite3.Connection,
    source: Path,
    status: os.stat_result | None,
    revision: int,
    remaining: str,
) -> None:
    """Stage on the same volume. The shelf revision and cleanup intent commit together."""
    token = uuid4().hex
    stage = source.with_name(".folio-removing-" + token)
    if status is not None:
        if not status.st_ino or os.path.lexists(stage):
            raise OSError("Unable to identify the source for removal")
        conn.execute(
            "INSERT INTO removal VALUES (?, ?, ?, ?, 0)",
            (token, str(source), str(status.st_dev), str(status.st_ino)),
        )
        conn.commit()
        conn.execute("BEGIN IMMEDIATE")
        # A second instance may have recovered the intent between transactions.
        if not conn.execute("SELECT 1 FROM removal WHERE token=?", (token,)).fetchone():
            raise OSError("The removal was superseded")
    try:
        if status is not None:
            if not os.path.samestat(status, source.lstat()) or source.resolve() != source:
                raise OSError("Source changed before removal")
            source.rename(stage)
        updated = conn.execute(
            "UPDATE shelf SET revision=?, items=? WHERE slot=1 AND revision=?",
            (revision + 1, remaining, revision),
        )
        if updated.rowcount != 1:
            raise OSError("The shelf changed during removal")
        conn.execute("UPDATE removal SET committed=1 WHERE token=?", (token,))
        conn.commit()
    except BaseException:
        conn.rollback()
        conn.execute("BEGIN IMMEDIATE")
        reconcile_removals(conn)
        conn.commit()
        raise
    # Do not report a failed deletion after it committed. Recovery retries any
    # interrupted cleanup using only the recorded staged path and identity.
    if status is not None:
        try:
            conn.execute("BEGIN IMMEDIATE")
            reconcile_removals(conn)
            conn.commit()
        except (OSError, sqlite3.Error):
            conn.rollback()
