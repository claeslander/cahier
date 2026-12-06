"""Folders: the default one, nesting, renaming, moving and deleting."""

import time


class Folders:
    """Part of Store (store/__init__.py): self.db is its connection."""

    def default_folder_id(self):
        row = self.db.execute("SELECT id FROM folders WHERE is_default = 1").fetchone()
        return row["id"] if row else None

    def folders(self):
        rows = self.db.execute("SELECT *," + self._source_sql("folders") +
                               " FROM folders ORDER BY is_default DESC, name COLLATE NOCASE")
        return [self._folder(r) for r in rows]

    def create_folder(self, name, parent_id=None):
        cur = self.db.execute(
            "INSERT INTO folders (name, parent_id, created_at) VALUES (?, ?, ?)",
            (self._unique_folder_name(name, parent_id), parent_id, time.time()),
        )
        self.db.commit()
        return self._folder(self.db.execute("SELECT * FROM folders WHERE id = ?", (cur.lastrowid,)).fetchone())

    def rename_folder(self, folder_id, name):
        name = name.strip()
        if not name:
            raise ValueError("Folder name can't be empty")
        self.db.execute("UPDATE folders SET name = ? WHERE id = ? AND is_default = 0", (name, folder_id))
        self.db.commit()

    def move_folder(self, folder_id, parent_id):
        if folder_id == parent_id or (parent_id is not None and folder_id in self._ancestors(parent_id)):
            raise ValueError("A folder can't be moved into itself")
        self.db.execute("UPDATE folders SET parent_id = ? WHERE id = ? AND is_default = 0", (parent_id, folder_id))
        self.db.commit()

    def delete_folder(self, folder_id):
        """Delete a folder and its subfolders; their notes go to Recently Deleted."""
        ids = [folder_id] + self._descendants(folder_id)
        default = self.default_folder_id()
        if default in ids:
            raise ValueError("The default folder can't be deleted")
        marks = ",".join("?" * len(ids))
        now = time.time()
        self.db.execute(
            f"UPDATE notes SET deleted_at = COALESCE(deleted_at, ?), folder_id = ? WHERE folder_id IN ({marks})",
            (now, default, *ids),
        )
        self.db.execute(f"DELETE FROM folders WHERE id IN ({marks})", ids)
        self.db.commit()

    def _unique_folder_name(self, name, parent_id):
        name = (name or "").strip() or "New Folder"
        existing = {
            r["name"].lower()
            for r in self.db.execute("SELECT name FROM folders WHERE parent_id IS ?", (parent_id,))
        }
        candidate, n = name, 2
        while candidate.lower() in existing:
            candidate = f"{name} {n}"
            n += 1
        return candidate

    def _descendants(self, folder_id):
        out, stack = [], [folder_id]
        while stack:
            for r in self.db.execute("SELECT id FROM folders WHERE parent_id = ?", (stack.pop(),)):
                out.append(r["id"])
                stack.append(r["id"])
        return out

    def _ancestors(self, folder_id):
        out = []
        row = self.db.execute("SELECT parent_id FROM folders WHERE id = ?", (folder_id,)).fetchone()
        while row and row["parent_id"] is not None:
            out.append(row["parent_id"])
            row = self.db.execute("SELECT parent_id FROM folders WHERE id = ?", (row["parent_id"],)).fetchone()
        return out

    def _folder(self, r):
        source = r["source"] if "source" in r.keys() and not r["is_default"] else None
        return {"id": r["id"], "name": r["name"], "parentId": r["parent_id"], "isDefault": bool(r["is_default"]),
                "source": source, "readOnly": self._read_only_source(source, "folders")}
