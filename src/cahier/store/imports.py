"""What importers and linked sources remember: which note came from where, and its folders."""


class Imports:
    """Part of Store (store/__init__.py): self.db is its connection."""

    def find_or_create_folder(self, name, parent_id=None):
        name = (name or "").strip() or "Notes"
        row = self.db.execute(
            "SELECT id FROM folders WHERE parent_id IS ? AND lower(name) = lower(?)", (parent_id, name)
        ).fetchone()
        if row:
            return row["id"]
        return self.create_folder(name, parent_id)["id"]

    def imported(self, source):
        """external_id -> (note_id, modified) for notes that still exist."""
        rows = self.db.execute(
            "SELECT i.external_id, i.note_id, i.modified FROM imports i JOIN notes n ON n.id = i.note_id"
            " WHERE i.source = ?", (source,)
        )
        return {r["external_id"]: (r["note_id"], r["modified"]) for r in rows}

    def save_imported_note(self, source, external_id, folder_id, data, created, modified, note_id=None):
        """Create (or overwrite) a note from an external source, keeping its original dates."""
        fields = (data.get("title", ""), data.get("snippet", ""), data.get("body", ""), data.get("plain", ""),
                  data.get("thumbnail"))
        if note_id is None:
            cur = self.db.execute(
                "INSERT INTO notes (id, folder_id, title, snippet, body, plain, thumbnail, created_at, updated_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (self._new_note_id(), folder_id, *fields, created, modified),
            )
            note_id = cur.lastrowid
        else:
            self.db.execute(
                "UPDATE notes SET title = ?, snippet = ?, body = ?, plain = ?, thumbnail = ?, updated_at = ?"
                " WHERE id = ?",
                (*fields, modified, note_id),
            )
        self._set_tags(note_id, data.get("tags", ()))
        self.db.execute(
            "INSERT INTO imports (source, external_id, note_id, modified) VALUES (?, ?, ?, ?)"
            " ON CONFLICT(source, external_id) DO UPDATE SET note_id = excluded.note_id, modified = excluded.modified",
            (source, external_id, note_id, modified),
        )
        return note_id

    def import_state(self, source):
        """external_id -> local state of every note ever imported from source (also locally deleted ones)."""
        rows = self.db.execute(
            "SELECT i.external_id, i.note_id, i.modified, n.id AS present, n.updated_at, n.deleted_at,"
            " n.folder_id, n.pinned FROM imports i LEFT JOIN notes n ON n.id = i.note_id WHERE i.source = ?",
            (source,),
        )
        return {r["external_id"]: {
            "note_id": r["note_id"], "modified": r["modified"], "present": r["present"] is not None,
            "updated_at": r["updated_at"], "deleted_at": r["deleted_at"], "folder_id": r["folder_id"],
            "pinned": bool(r["pinned"]),
        } for r in rows}

    def forget_import(self, source, external_id):
        self.db.execute("DELETE FROM imports WHERE source = ? AND external_id = ?", (source, external_id))

    def mapping(self, source):
        """Generic external id -> local id map stored in the imports table (used for folders)."""
        return {r["external_id"]: r["note_id"] for r in
                self.db.execute("SELECT external_id, note_id FROM imports WHERE source = ?", (source,))}

    def set_mapping(self, source, external_id, local_id):
        self.db.execute(
            "INSERT INTO imports (source, external_id, note_id, modified) VALUES (?, ?, ?, 0)"
            " ON CONFLICT(source, external_id) DO UPDATE SET note_id = excluded.note_id",
            (source, external_id, local_id),
        )

    def folder_exists(self, folder_id):
        return self.db.execute("SELECT 1 FROM folders WHERE id = ?", (folder_id,)).fetchone() is not None

    def folder_name(self, folder_id):
        r = self.db.execute("SELECT name FROM folders WHERE id = ?", (folder_id,)).fetchone()
        return r["name"] if r else None
