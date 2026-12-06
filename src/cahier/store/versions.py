"""Earlier versions of notes: kept on edits and before changes, at most a hundred a note."""

import time


class Versions:
    """Part of Store (store/__init__.py): self.db is its connection."""

    VERSIONS_PER_NOTE = 100
    EDIT_SNAPSHOT_EVERY = 600  # seconds between automatic snapshots while editing

    def add_version(self, note_id, reason, title, body, extra=None):
        """Keep a copy of a note's content. Never used for locked notes (it would store plaintext)."""
        if not body or not body.strip():
            return None
        last = self.db.execute("SELECT body FROM versions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
                               (note_id,)).fetchone()
        if last and last["body"] == body and extra is None:
            return None
        cur = self.db.execute("INSERT INTO versions (note_id, created_at, reason, title, body, extra) VALUES (?, ?, ?, ?, ?, ?)",
                              (note_id, time.time(), reason, title or "", body, extra))
        self.db.execute(
            "DELETE FROM versions WHERE note_id = ? AND id NOT IN"
            " (SELECT id FROM versions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)",
            (note_id, note_id, self.VERSIONS_PER_NOTE))
        return cur.lastrowid

    def snapshot_current(self, note_id, reason):
        """Save the note's current body as a version (skipped for locked notes)."""
        r = self.db.execute("SELECT title, body, locked FROM notes WHERE id = ?", (note_id,)).fetchone()
        if r and not r["locked"]:
            return self.add_version(note_id, reason, r["title"], r["body"])
        return None

    def maybe_snapshot_before_edit(self, note_id):
        r = self.db.execute("SELECT max(created_at) AS t FROM versions WHERE note_id = ?", (note_id,)).fetchone()
        if r["t"] is None or time.time() - r["t"] >= self.EDIT_SNAPSHOT_EVERY:
            self.snapshot_current(note_id, "edit")

    def versions(self, note_id):
        return [{"id": r["id"], "createdAt": r["created_at"], "reason": r["reason"], "title": r["title"]}
                for r in self.db.execute("SELECT id, created_at, reason, title FROM versions WHERE note_id = ?"
                                         " ORDER BY created_at DESC, id DESC", (note_id,))]

    def version(self, version_id):
        r = self.db.execute("SELECT * FROM versions WHERE id = ?", (version_id,)).fetchone()
        if r is None:
            raise KeyError(f"No version {version_id}")
        return {"id": r["id"], "noteId": r["note_id"], "createdAt": r["created_at"], "reason": r["reason"],
                "title": r["title"], "body": r["body"]}
