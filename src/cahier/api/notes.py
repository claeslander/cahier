"""Bridge methods for notes, folders and settings."""

import base64
import re
import sys

from .. import __version__, crypto
from ..attachments import file_uri, rewrite_legacy_uris


class NotesApi:
    # ------------------------------------------------------------ bootstrap

    def bootstrap(self):
        return {
            "version": __version__,
            "folders": self.store.folders(),
            "notes": self.store.notes(),
            "settings": self.store.settings(),
            "defaultFolderId": self.store.default_folder_id(),
            "systemTheme": self.win.system_theme(),
            "lockConfigured": self.store.get_setting("lock.verifier") is not None,
            "lockHint": self.store.get_setting("lock.hint", ""),
            "windowActive": self.win.is_active(),
            "rounded": self.win.rounded,
            "maximized": self.win.is_maximized(),
            "icloudConfigured": self.win.icloud_configured(),
            "startAction": self.win.take_start_action(),
            "firstRun": self.store.first_run,  # a new notes database: the app asks where you come from
            "look": self.win.look.read(),
        }

    def log(self, *parts):
        print("[web]", *parts, file=sys.stderr)

    def setTextFocus(self, editing):
        self.win.text_focused = bool(editing)

    # ---------------------------------------------------------------- notes

    def getNote(self, note_id):
        row = self.store.note_row(note_id)
        if row["locked"]:
            if self.keys is None:
                raise PermissionError("locked")
            # Locked notes can't be migrated without the password: their old file:// links are fixed here.
            return {"body": rewrite_legacy_uris(crypto.decrypt(self.keys, row["locked_payload"]),
                                                self.store.attachments_dir)}
        return {"body": row["body"]}

    def createNote(self, folder_id, body=""):
        return self.store.create_note(folder_id, body=body)

    def importNote(self, folder_id, data, created=None, modified=None):
        """A note from elsewhere; created and modified (seconds since 1970) keep its original dates. Photos
        that arrive inline (data: URIs) are stored as attachment files, like pasted ones."""
        data = dict(data, body=self._store_inline_images(data.get("body", "")))
        meta = self.store.create_note(folder_id)
        meta = self.store.save_note(meta["id"], data)
        if created or modified:
            meta = self.store.set_dates(meta["id"], created or meta["createdAt"], modified or created or meta["updatedAt"])
        return meta

    INLINE_IMAGE = re.compile(r'src="data:image/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)"')

    def _store_inline_images(self, body):
        def store(m):
            try:
                data = base64.b64decode(m.group(2), validate=True)
            except ValueError:  # not valid base64: leave it, the page shows a broken image as before
                return m.group(0)
            path = self._attachment_path(f"imported.{'jpg' if m.group(1) == 'jpeg' else m.group(1)}")
            with open(path, "wb") as fh:
                fh.write(data)
            return f'src="{file_uri(path)}"'
        return self.INLINE_IMAGE.sub(store, body or "")

    def _writable(self, note_id):
        """Read-only notes (mirrors of another place, such as iCloud) can only be read, deleted and copied."""
        if self.store.is_read_only(note_id):
            raise PermissionError("readonly")

    def saveNote(self, note_id, data):
        self._writable(note_id)
        row = self.store.note_row(note_id)
        if row["locked"]:
            if self.keys is None:
                raise PermissionError("locked")
            return self.store.save_note(note_id, data, crypto.encrypt(self.keys, data.get("body", "")))
        return self.store.save_note(note_id, data)

    def noteVersions(self, note_id):
        return self.store.versions(note_id)

    def noteVersion(self, version_id):
        return self.store.version(version_id)

    def snapshotNote(self, note_id, reason):
        """Save the current content as a version (e.g. right before restoring an older one)."""
        self._writable(note_id)
        self.store.snapshot_current(note_id, reason)
        self.store.commit()

    def deleteNote(self, note_id, permanently=False):
        if permanently:
            self.store.delete_note(note_id)
            return None
        return self.store.trash_note(note_id)

    def discardEmptyNote(self, note_id):
        """Leaving a note that looks empty: it is erased only if it never held anything. A note that
        did goes to Recently Deleted instead, so a wrong 'empty' in the page can't lose any text.
        Returns the note's meta when it was kept, None when it was erased."""
        if self.store.ever_had_content(note_id):
            return self.store.trash_note(note_id)
        self.store.delete_note(note_id)
        return None

    def recoverNote(self, note_id):
        return self.store.recover_note(note_id)

    def emptyTrash(self):
        self.store.empty_trash()

    def moveNote(self, note_id, folder_id):
        self._writable(note_id)
        return self.store.move_note(note_id, folder_id)

    def setPinned(self, note_id, pinned):
        self._writable(note_id)
        return self.store.set_pinned(note_id, pinned)

    def restoreNoteState(self, note_id, folder_id, pinned, deleted_at):
        """Undo/redo of a move, pin or delete: only ever returns a note to a state it was in before."""
        return self.store.restore_note_state(note_id, folder_id, pinned, deleted_at)

    def duplicateNote(self, note_id):
        return self.store.duplicate_note(note_id)

    def search(self, query):
        return self.store.search(query)

    # -------------------------------------------------------------- folders

    def createFolder(self, name, parent_id=None):
        return self.store.create_folder(name, parent_id)

    def renameFolder(self, folder_id, name):
        self.store.rename_folder(folder_id, name)
        return self.store.folders()

    def moveFolder(self, folder_id, parent_id):
        self.store.move_folder(folder_id, parent_id)
        return self.store.folders()

    def deleteFolder(self, folder_id):
        self.store.delete_folder(folder_id)
        return {"folders": self.store.folders(), "notes": self.store.notes()}

    # ------------------------------------------------------------- settings

    def setSetting(self, key, value):
        self.store.set_setting(key, value)

    def setTheme(self, theme):
        self.win.apply_theme(theme)
