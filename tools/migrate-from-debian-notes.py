#!/usr/bin/env python3
"""One-off: copy the notes of "Notes for Debian" (~/.local/share/debian-notes) into Cahier's folder
(~/.local/share/cahier). Not part of the app and never installed: the app had one user before its
rename. The old folder is left as it was; the copy is refused if Cahier already has notes.

    python3 tools/migrate-from-debian-notes.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src"))

from gi.repository import GLib  # noqa: E402

from cahier.paths import LEGACY_SLUG, migrate_legacy_data  # noqa: E402
from cahier import SLUG  # noqa: E402

old = os.path.join(GLib.get_user_data_dir(), LEGACY_SLUG)
new = os.path.join(GLib.get_user_data_dir(), SLUG)
if migrate_legacy_data(new, old):
    print("Done. Start Cahier: the links to photos and files are updated when it opens the notes.")
else:
    print(f"Nothing copied: {new} already has notes, or {old} has none.")
