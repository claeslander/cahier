"""Where Cahier keeps things, and the one-time move from the folder of before the rename."""

import os
import shutil
import sqlite3
import sys
import traceback

from gi.repository import GLib

from . import SLUG

LEGACY_SLUG = "debian-notes"
PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(PACKAGE_DIR, "web")


def env(name, default=None):
    """CAHIER_<name>, or NOTES_<name> as it was called before the rename."""
    return os.environ.get("CAHIER_" + name) or os.environ.get("NOTES_" + name) or default


def data_dir():
    override = env("DATA_DIR")
    path = override or os.path.join(GLib.get_user_data_dir(), SLUG)
    if not override:
        try:
            migrate_legacy_data(path, os.path.join(GLib.get_user_data_dir(), LEGACY_SLUG))
        except Exception:  # never stop the app from starting; the old folder is untouched
            traceback.print_exc()
    os.makedirs(path, exist_ok=True)
    os.chmod(path, 0o700)  # notes, locked-note keys and sessions live here
    return path


def migrate_legacy_data(new, old):
    """Copy the notes of before the rename (~/.local/share/debian-notes) into the new folder.

    A copy, not a move: the old folder stays as it was, so an older version still opens it and nothing
    is lost if this fails halfway. Everything is first copied next to the new folder; then each item
    is moved into place, the database last, so the new folder only counts as set up (it has a
    notes.db) once the copy is complete. The new folder may already exist without notes (WebKit
    creates a folder named after the program): what is in it is kept. The database goes through
    SQLite's backup API: a consistent copy, write-ahead log included, even while an old version runs.
    Returns whether it copied anything."""
    if os.path.exists(os.path.join(new, "notes.db")) or not os.path.isfile(os.path.join(old, "notes.db")):
        return False
    tmp = new + ".migrating"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp, mode=0o700)
    for name in os.listdir(old):
        if name.startswith("notes.db"):
            continue
        src, dst = os.path.join(old, name), os.path.join(tmp, name)
        if os.path.isdir(src) and not os.path.islink(src):
            shutil.copytree(src, dst, symlinks=True)
        else:
            shutil.copy2(src, dst, follow_symlinks=False)
    source = sqlite3.connect(os.path.join(old, "notes.db"))
    target = sqlite3.connect(os.path.join(tmp, "notes.db"))
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()
    os.makedirs(new, mode=0o700, exist_ok=True)
    for name in sorted(os.listdir(tmp), key=lambda n: n == "notes.db"):  # the database last
        if not os.path.lexists(os.path.join(new, name)):
            os.rename(os.path.join(tmp, name), os.path.join(new, name))
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"Copied your notes from {old} to {new}", file=sys.stderr)
    return True


def webkit_dirs(data):
    """Where WebKit keeps the page's own storage and cache: inside the app's data folder (and the user's
    cache folder), not in a folder WebKit names after the program."""
    return os.path.join(data, "webkit"), os.path.join(GLib.get_user_cache_dir(), SLUG, "webkit")


def runtime_path(name):
    """A file or folder in the user's runtime folder: in memory, private to the user, gone at logout."""
    return os.path.join(GLib.get_user_runtime_dir() or GLib.get_tmp_dir(), f"{SLUG}-{name}")
