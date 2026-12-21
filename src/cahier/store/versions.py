"""Earlier versions of notes: kept on edits and before changes, at most a hundred a note. Those of a
locked note are encrypted like the note (api/locking.py encrypts and decrypts them)."""

import time


class Versions:
    """Part of Store (store/__init__.py): self.db is its connection."""

    VERSIONS_PER_NOTE = 100
    EDIT_SNAPSHOT_EVERY = 600  # seconds between automatic snapshots while editing

    def add_version(self, note_id, reason, title, body, extra=None, locked=False):
        """Keep a copy of a note's content. A locked note's version is its encrypted payload (locked=True),
        copied as it is: never decrypted to be stored, and without a title."""
        if not body or not body.strip():
            return None
        last = self.db.execute("SELECT body FROM versions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
                               (note_id,)).fetchone()
        if last and last["body"] == body and extra is None:
            return None
        cur = self.db.execute("INSERT INTO versions (note_id, created_at, reason, title, body, extra, locked)"
                              " VALUES (?, ?, ?, ?, ?, ?, ?)",
                              (note_id, time.time(), reason, "" if locked else (title or ""), body, extra, int(bool(locked))))
        self.db.execute(
            "DELETE FROM versions WHERE note_id = ? AND id NOT IN"
            " (SELECT id FROM versions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)",
            (note_id, note_id, self.VERSIONS_PER_NOTE))
        return cur.lastrowid

    def snapshot_current(self, note_id, reason):
        """Save the note's current content as a version: for a locked note, its encrypted payload."""
        r = self.db.execute("SELECT title, body, locked, locked_payload FROM notes WHERE id = ?", (note_id,)).fetchone()
        if r is None:
            return None
        if r["locked"]:
            return self.add_version(note_id, reason, "", r["locked_payload"], locked=True)
        return self.add_version(note_id, reason, r["title"], r["body"])

    def maybe_snapshot_before_edit(self, note_id):
        r = self.db.execute("SELECT max(created_at) AS t FROM versions WHERE note_id = ?", (note_id,)).fetchone()
        if r["t"] is None or time.time() - r["t"] >= self.EDIT_SNAPSHOT_EVERY:
            self.snapshot_current(note_id, "edit")

    def versions(self, note_id):
        return [{"id": r["id"], "createdAt": r["created_at"], "reason": r["reason"], "title": r["title"], "locked": bool(r["locked"])}
                for r in self.db.execute("SELECT id, created_at, reason, title, locked FROM versions WHERE note_id = ?"
                                         " ORDER BY created_at DESC, id DESC", (note_id,))]

    def version(self, version_id):
        r = self.db.execute("SELECT * FROM versions WHERE id = ?", (version_id,)).fetchone()
        if r is None:
            raise KeyError(f"No version {version_id}")
        return {"id": r["id"], "noteId": r["note_id"], "createdAt": r["created_at"], "reason": r["reason"],
                "title": r["title"], "body": r["body"], "locked": bool(r["locked"])}

    def version_bodies(self, note_id=None, locked=None):
        """(id, note_id, body) of the versions of one note, or of all, optionally only locked or plain ones."""
        sql, args = "SELECT id, note_id, body FROM versions WHERE 1", []
        if note_id is not None:
            sql, args = sql + " AND note_id = ?", args + [note_id]
        if locked is not None:
            sql, args = sql + " AND locked = ?", args + [int(bool(locked))]
        return self.db.execute(sql, args).fetchall()

    def set_version_body(self, version_id, body, locked):
        """Replace a version's content (encrypted when locked, which also drops its title). The caller commits."""
        if locked:
            self.db.execute("UPDATE versions SET body = ?, locked = 1, title = '' WHERE id = ?", (body, version_id))
        else:
            self.db.execute("UPDATE versions SET body = ?, locked = 0 WHERE id = ?", (body, version_id))

    def delete_version(self, version_id):
        self.db.execute("DELETE FROM versions WHERE id = ?", (version_id,))
