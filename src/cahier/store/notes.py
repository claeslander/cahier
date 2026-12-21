"""Notes: their metadata, saving, locking, the trash, duplicates, tags and search."""

import json
import re
import time

TRASH_RETENTION_DAYS = 30

_MEDIA = re.compile(r"<(img|table)\b|nt-file|nt-audio|nt-math", re.I)


def _has_content(body):
    """Text, a photo, a table or a file in a note body (HTML)."""
    body = body or ""
    if _MEDIA.search(body):
        return True
    text = re.sub(r"<[^>]*>", "", body).replace("&nbsp;", " ").replace(" ", " ")
    return bool(text.strip())


class Notes:
    """Part of Store (store/__init__.py): self.db is its connection."""

    def notes(self):
        tags = {}
        for r in self.db.execute("SELECT note_id, tag FROM note_tags ORDER BY tag"):
            tags.setdefault(r["note_id"], []).append(r["tag"])
        rows = self.db.execute(
            "SELECT id, folder_id, title, snippet, substr(plain, 1, 400) AS preview, thumbnail,"
            " created_at, updated_at, pinned, locked, deleted_at," + self._source_sql("notes") + " FROM notes"
        )
        return [self._meta(r, tags.get(r["id"], [])) for r in rows]

    def note_meta(self, note_id):
        r = self.db.execute(
            "SELECT id, folder_id, title, snippet, substr(plain, 1, 400) AS preview, thumbnail,"
            " created_at, updated_at, pinned, locked, deleted_at," + self._source_sql("notes") + " FROM notes WHERE id = ?",
            (note_id,),
        ).fetchone()
        if r is None:
            raise KeyError(f"No note {note_id}")
        tags = [t["tag"] for t in self.db.execute("SELECT tag FROM note_tags WHERE note_id = ? ORDER BY tag", (note_id,))]
        return self._meta(r, tags)

    def note_source(self, note_id):
        """The linked source a note mirrors (such as "icloud"), or None for a note of this computer."""
        r = self.db.execute("SELECT" + self._source_sql("notes") + " FROM notes WHERE id = ?", (note_id,)).fetchone()
        return r["source"] if r else None

    def is_read_only(self, note_id):
        """Notes that mirror a note elsewhere (an iCloud note) are read-only here; a sync keeps them current."""
        return self._read_only_source(self.note_source(note_id))

    def note_row(self, note_id):
        r = self.db.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if r is None:
            raise KeyError(f"No note {note_id}")
        return r

    def _new_note_id(self):
        """An id no note ever had. SQLite would hand out the id of a note deleted for good again, and a link
        from another source (or an undo step) still pointing at that id would then latch onto the new note."""
        row = self.db.execute("SELECT max((SELECT ifnull(max(id), 0) FROM notes),"
                              " (SELECT ifnull(max(note_id), 0) FROM imports))").fetchone()
        note_id = max(row[0], self.get_setting("notes.lastId", 0) or 0) + 1
        self.db.execute("INSERT INTO settings (key, value) VALUES ('notes.lastId', ?)"
                        " ON CONFLICT(key) DO UPDATE SET value = excluded.value", (json.dumps(note_id),))
        return note_id

    def create_note(self, folder_id, body="", title="", snippet="", plain="", tags=(), created_at=None):
        now = time.time()
        if folder_id is None or not self.db.execute("SELECT 1 FROM folders WHERE id = ?", (folder_id,)).fetchone():
            folder_id = self.default_folder_id()
        cur = self.db.execute(
            "INSERT INTO notes (id, folder_id, title, snippet, body, plain, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (self._new_note_id(), folder_id, title, snippet, body, plain, created_at or now, created_at or now),
        )
        self._set_tags(cur.lastrowid, tags)
        self.db.commit()
        return self.note_meta(cur.lastrowid)

    def save_note(self, note_id, data, locked_payload=None):
        """Store editor output. For locked notes the body arrives encrypted in locked_payload."""
        now = time.time()
        self.maybe_snapshot_before_edit(note_id)  # a locked note's: its encrypted payload, as it was
        if locked_payload is not None:
            self.db.execute(
                "UPDATE notes SET title = ?, snippet = '', body = '', plain = '', thumbnail = NULL,"
                " locked_payload = ?, updated_at = ? WHERE id = ?",
                (data.get("title", ""), locked_payload, now, note_id),
            )
            self._set_tags(note_id, ())
        else:
            self.db.execute(
                "UPDATE notes SET title = ?, snippet = ?, body = ?, plain = ?, thumbnail = ?, updated_at = ?"
                " WHERE id = ?",
                (
                    data.get("title", ""),
                    data.get("snippet", ""),
                    data.get("body", ""),
                    data.get("plain", ""),
                    data.get("thumbnail"),
                    now,
                    note_id,
                ),
            )
            self._set_tags(note_id, data.get("tags", ()))
        self.db.commit()
        return self.note_meta(note_id)

    def set_locked(self, note_id, payload, title=None):
        """payload=None removes the lock (caller then saves the plaintext body)."""
        if payload is None:
            self.db.execute("UPDATE notes SET locked = 0, locked_payload = NULL WHERE id = ?", (note_id,))
        else:
            self.db.execute(
                "UPDATE notes SET locked = 1, locked_payload = ?, body = '', plain = '', snippet = '',"
                " thumbnail = NULL, title = coalesce(?, title), updated_at = ? WHERE id = ?",
                (payload, title, time.time(), note_id),
            )
            # The caller encrypted the note's history first (api/locking.py lockNote). Any version still in
            # plaintext goes: a locked note's history is never readable without the password.
            self.db.execute("DELETE FROM versions WHERE note_id = ? AND NOT locked", (note_id,))
            self._set_tags(note_id, ())
        self.db.commit()
        if payload is not None:
            self.flush_journal()
        return self.note_meta(note_id)

    def remove_lock(self, note_id, body):
        """Unlock a note and put its plaintext body back in one step: a crash in between would
        otherwise leave a note with neither its encrypted nor its plain content."""
        self.db.execute("UPDATE notes SET locked = 0, locked_payload = NULL, body = ? WHERE id = ?", (body, note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def set_dates(self, note_id, created, modified):
        """Give a note the dates it had elsewhere (an import)."""
        self.db.execute("UPDATE notes SET created_at = ?, updated_at = ? WHERE id = ?", (float(created), float(modified), note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def references(self, needle):
        """Notes and versions (plaintext ones) whose content mentions needle, such as an attachment file name."""
        like = "%" + needle.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        r = self.db.execute(
            "SELECT (SELECT count(*) FROM notes WHERE body LIKE ? ESCAPE '\\')"
            " + (SELECT count(*) FROM versions WHERE body LIKE ? ESCAPE '\\')", (like, like)).fetchone()
        return r[0]

    def locked_notes(self):
        return self.db.execute("SELECT id, locked_payload FROM notes WHERE locked = 1").fetchall()

    def update_locked_payload(self, note_id, payload):
        self.db.execute("UPDATE notes SET locked_payload = ? WHERE id = ?", (payload, note_id))

    def commit(self):
        self.db.commit()

    def move_note(self, note_id, folder_id):
        self.db.execute("UPDATE notes SET folder_id = ?, deleted_at = NULL WHERE id = ?", (folder_id, note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def set_pinned(self, note_id, pinned):
        self.db.execute("UPDATE notes SET pinned = ? WHERE id = ?", (1 if pinned else 0, note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def restore_note_state(self, note_id, folder_id, pinned, deleted_at):
        """Put a note back where it was (undo of a move, pin or delete)."""
        if not self.folder_exists(folder_id):
            folder_id = self.default_folder_id()
        self.db.execute("UPDATE notes SET folder_id = ?, pinned = ?, deleted_at = ? WHERE id = ?",
                        (folder_id, 1 if pinned else 0, deleted_at, note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def trash_note(self, note_id):
        self.db.execute("UPDATE notes SET deleted_at = ?, pinned = 0 WHERE id = ?", (time.time(), note_id))
        self.db.commit()
        return self.note_meta(note_id)

    def recover_note(self, note_id):
        self.db.execute("UPDATE notes SET deleted_at = NULL WHERE id = ?", (note_id,))
        self.db.commit()
        return self.note_meta(note_id)

    def ever_had_content(self, note_id):
        """Whether the note holds, or once held, anything: text, a photo or file, a lock, or a saved version."""
        r = self.note_row(note_id)
        if r["locked"] or r["plain"].strip() or _has_content(r["body"]):
            return True
        return any(_has_content(v["body"]) or (v["title"] or "").strip()
                   for v in self.db.execute("SELECT title, body FROM versions WHERE note_id = ?", (note_id,)))

    def delete_note(self, note_id):
        self.db.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        self.db.commit()
        self.flush_journal()

    def empty_trash(self):
        self.db.execute("DELETE FROM notes WHERE deleted_at IS NOT NULL")
        self.db.commit()
        self.flush_journal()

    def duplicate_note(self, note_id):
        r = self.note_row(note_id)
        now = time.time()
        cur = self.db.execute(
            "INSERT INTO notes (id, folder_id, title, snippet, body, plain, thumbnail, created_at, updated_at,"
            " locked, locked_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (self._new_note_id(), r["folder_id"], r["title"], r["snippet"], r["body"], r["plain"], r["thumbnail"], now, now,
             r["locked"], r["locked_payload"]),
        )
        self.db.execute(
            "INSERT INTO note_tags (note_id, tag) SELECT ?, tag FROM note_tags WHERE note_id = ?",
            (cur.lastrowid, note_id),
        )
        self.db.commit()
        return self.note_meta(cur.lastrowid)

    def search(self, query):
        terms = [t for t in query.lower().split() if t]
        if not terms:
            return []
        clauses = " AND ".join("(lower(title) LIKE ? OR lower(plain) LIKE ?)" for _ in terms)
        params = []
        for t in terms:
            like = "%" + t.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            params += [like, like]
        clauses = clauses.replace("LIKE ?", "LIKE ? ESCAPE '\\'")
        rows = self.db.execute(f"SELECT id FROM notes WHERE deleted_at IS NULL AND {clauses}", params)
        return [r["id"] for r in rows]

    def purge_trash(self):
        cutoff = time.time() - TRASH_RETENTION_DAYS * 86400
        if self.db.execute("DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?", (cutoff,)).rowcount:
            self.db.commit()
            self.flush_journal()
        self.db.commit()

    def _set_tags(self, note_id, tags):
        self.db.execute("DELETE FROM note_tags WHERE note_id = ?", (note_id,))
        clean = {str(t).strip().lower()[:64] for t in tags if str(t).strip()}
        self.db.executemany("INSERT INTO note_tags (note_id, tag) VALUES (?, ?)", [(note_id, t) for t in clean])

    def _meta(self, r, tags):
        locked = bool(r["locked"])
        return {
            "id": r["id"],
            "folderId": r["folder_id"],
            "title": r["title"],
            "snippet": "" if locked else r["snippet"],
            "preview": "" if locked else (r["preview"] or ""),
            "thumbnail": None if locked else r["thumbnail"],
            "createdAt": r["created_at"],
            "updatedAt": r["updated_at"],
            "pinned": bool(r["pinned"]),
            "locked": locked,
            "source": r["source"],
            "readOnly": self._read_only_source(r["source"]),
            "deletedAt": r["deleted_at"],
            "tags": tags,
        }
