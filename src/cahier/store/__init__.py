"""SQLite persistence for folders, notes, tags and settings. Store brings together the areas, each in a
module of its own: folders, notes, imports, versions and settings; the schema and its migrations are in
schema.py."""

import os
import sqlite3
import time

from .folders import Folders
from .imports import Imports
from .notes import Notes
from .schema import MIGRATIONS, SCHEMA, SCHEMA_VERSION
from .settings import Settings
from .versions import Versions

__all__ = ["SCHEMA_VERSION", "Store"]


class Store(Folders, Notes, Imports, Versions, Settings):
    # Sources whose notes mirror a note elsewhere, with the source of their folders: a plugin registers
    # them (register_source) and the store remembers them in the setting "store.linkedSources".

    def __init__(self, data_dir):
        self.data_dir = data_dir
        self.attachments_dir = os.path.join(data_dir, "attachments")
        os.makedirs(self.attachments_dir, exist_ok=True)
        self.db = sqlite3.connect(os.path.join(data_dir, "notes.db"))
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.execute("PRAGMA journal_mode = WAL")
        # Deleted text (old versions, a note's plaintext once it is locked) is overwritten, not just freed.
        self.db.execute("PRAGMA secure_delete = ON")
        self.db.executescript(SCHEMA)
        self.migrate()
        self.linked_sources = dict(self.get_setting("store.linkedSources", {}) or {})
        self.first_run = self.default_folder_id() is None
        if self.first_run:
            self.db.execute(
                "INSERT INTO folders (name, is_default, created_at) VALUES (?, 1, ?)",
                ("Notes", time.time()),
            )
            self.db.commit()
        self.purge_trash()
        if not self.get_setting("store.scrubbed"):
            self.scrub()
            self.set_setting("store.scrubbed", True)

    # ------------------------------------------------------------- migrations

    def schema_version(self):
        return self.db.execute("PRAGMA user_version").fetchone()[0]

    def migrate(self):
        """Run the migrations this database hasn't had yet. A step that fails is rolled back and stops
        the app from opening the database, rather than letting it run on half-migrated data."""
        current = self.schema_version()
        if current > SCHEMA_VERSION:
            raise RuntimeError(f"These notes were saved by a newer version of the app (schema {current}); "
                               "update the app to open them")
        for version, step in MIGRATIONS:
            if version <= current:
                continue
            try:
                if step is not None:
                    step(self)
                self.db.execute(f"PRAGMA user_version = {int(version)}")
                self.db.commit()
            except Exception:
                self.db.rollback()
                raise

    def register_source(self, source, folders=None, read_only=True):
        """A place whose notes mirror notes elsewhere: they get this source and, if read_only, can't be edited."""
        self.linked_sources[source] = {"folders": folders, "read_only": read_only}
        self.set_setting("store.linkedSources", self.linked_sources)

    def _source_sql(self, kind):
        """SQL giving the linked source of a note (kind "notes") or folder (kind "folders"), or NULL."""
        names = [s for s, cfg in self.linked_sources.items()] if kind == "notes" else \
            [cfg["folders"] for cfg in self.linked_sources.values() if cfg.get("folders")]
        if not names:
            return " NULL AS source"
        quoted = ",".join("'" + n.replace("'", "''") + "'" for n in names)
        return (f" (SELECT i.source FROM imports i WHERE i.note_id = {kind}.id AND i.source IN ({quoted})"
                " ORDER BY i.source LIMIT 1) AS source")

    def _read_only_source(self, source, kind="notes"):
        if not source:
            return False
        if kind == "notes":
            return bool(self.linked_sources.get(source, {}).get("read_only"))
        return any(cfg.get("folders") == source and cfg.get("read_only") for cfg in self.linked_sources.values())


    def flush_journal(self):
        """Move the write-ahead log into the database and empty it: until then it keeps earlier
        copies of changed pages, plaintext of a note that was just locked or deleted included."""
        self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)")

    def scrub(self):
        """Rebuild the database so free pages holding text from before secure_delete are gone."""
        self.db.commit()
        self.db.execute("VACUUM")
        self.flush_journal()

    def close(self):
        self.db.commit()
        self.db.close()
