"""Bridge methods for locked notes and the encrypted attachments they show."""

import html
import json
import os
import re
import urllib.parse

from .. import crypto
from ..attachments import (ATTACHMENT_REF, LOCKED_PREFIX, clear_open_copies, file_path, file_uri,
                           rewrite_legacy_uris, wipe_file)


class LockingApi:
    # -------------------------------------------------------------- locking

    def setLockPassword(self, password, hint=""):
        if self.store.get_setting("lock.verifier") is not None:
            raise PermissionError("A password is already set")
        if not password:
            raise ValueError("Password can't be empty")
        salt = crypto.new_salt()
        keys = crypto.derive(password, salt)
        self.store.set_setting("lock.salt", salt)
        self.store.set_setting("lock.verifier", crypto.verifier(keys))
        self.store.set_setting("lock.hint", hint)
        self.keys = keys
        return True

    def unlock(self, password):
        salt = self.store.get_setting("lock.salt")
        expected = self.store.get_setting("lock.verifier")
        if salt is None or expected is None:
            return False
        keys = crypto.derive(password, salt)
        if not crypto.check(keys, expected):
            return False
        first = self.keys is None
        self.keys = keys
        if first:
            self._seal_old_locked_notes()
        return True

    def _seal_old_locked_notes(self):
        """Locked notes from before attachments were encrypted still point at plain files."""
        originals = []
        for row in self.store.locked_notes():
            try:
                body = crypto.decrypt(self.keys, row["locked_payload"])
            except ValueError:
                continue
            sealed, plain = self._seal_attachments(body)
            if plain:
                self.store.update_locked_payload(row["id"], crypto.encrypt(self.keys, sealed))
                originals += plain
        if originals:
            self.store.commit()
            self.store.flush_journal()
            self._discard_plain(originals)

    def changeLockPassword(self, old, new, hint=""):
        if not new:
            raise ValueError("Password can't be empty")
        if not self.unlock(old):
            return False
        old_keys = self.keys
        salt = crypto.new_salt()
        new_keys = crypto.derive(new, salt)
        swaps = []
        try:
            for row in self.store.locked_notes():
                plain = crypto.decrypt(old_keys, row["locked_payload"])
                self.store.update_locked_payload(row["id"], crypto.encrypt(new_keys, plain))
            for v in self.store.version_bodies(locked=True):
                try:
                    plain = crypto.decrypt(old_keys, v["body"])
                except ValueError:  # a damaged version can't be read with any password: it goes
                    self.store.delete_version(v["id"])
                    continue
                self.store.set_version_body(v["id"], crypto.encrypt(new_keys, plain), locked=True)
            # Attachments are rewritten next to the old files first and only swapped in once the notes
            # are saved with the new password.
            for name in os.listdir(self.store.attachments_dir):
                path = os.path.join(self.store.attachments_dir, name)
                if not name.endswith(".locked"):
                    continue
                try:
                    with open(path, "rb") as fh:
                        data = crypto.decrypt_bytes(old_keys, fh.read())
                except (OSError, ValueError):
                    continue
                with open(path + ".new", "wb") as fh:
                    fh.write(crypto.encrypt_bytes(new_keys, data))
                swaps.append(path)
        except Exception:
            # Without this, the next commit (any setting) would save notes encrypted with a password
            # that was never stored, and they could not be opened again.
            self.store.db.rollback()
            for path in swaps:
                wipe_file(path + ".new")
            raise
        for key, value in (("lock.salt", salt), ("lock.verifier", crypto.verifier(new_keys)), ("lock.hint", hint)):
            self.store.db.execute("INSERT INTO settings (key, value) VALUES (?, ?)"
                                  " ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, json.dumps(value)))
        self.store.commit()
        for path in swaps:
            os.replace(path + ".new", path)
        self.keys = new_keys
        return True

    def closeLockedNotes(self):
        self.keys = None
        self._sealed = {}
        clear_open_copies()

    def lockNote(self, note_id, data):
        self._writable(note_id)
        if self.keys is None:
            raise PermissionError("locked")
        body, originals = self._seal_attachments(data.get("body", ""))
        # Its history is encrypted with it, photos and files included, in the same transaction.
        for v in self.store.version_bodies(note_id, locked=False):
            sealed, plain = self._seal_attachments(v["body"])
            self.store.set_version_body(v["id"], crypto.encrypt(self.keys, sealed), locked=True)
            originals += [p for p in plain if p not in originals]
        # Of a note without a title of its own, the title is a line of its text: that stays private.
        title = data.get("title", "") if data.get("ownTitle", "line") else ""
        meta = self.store.set_locked(note_id, crypto.encrypt(self.keys, body), title)
        self._discard_plain(originals)
        return meta

    def _save_locked(self, note_id, data):
        """Save a locked note. Attachments pasted from a note that isn't locked are encrypted first; "sealed" in
        the answer says which ones, so the page shows the encrypted copies from then on."""
        text = data.get("body", "")
        body, originals = self._seal_attachments(text)
        # The title is kept unencrypted, for the list. When it was emptied or deleted, the note keeps the one it had:
        # the next line, which was private until then, must not take its place.
        if data.get("ownTitle", "heading") != "heading":
            data = dict(data, title=self.store.note_row(note_id)["title"])
        meta = self.store.save_note(note_id, data, crypto.encrypt(self.keys, body))
        self._discard_plain(originals)
        sealed = {m.group(2): self._sealed[m.group(2)] for m in ATTACHMENT_REF.finditer(text) if m.group(2) in self._sealed}
        return dict(meta, sealed=sealed) if sealed else meta

    def removeLock(self, note_id):
        if self.keys is None:
            raise PermissionError("locked")
        row = self.store.note_row(note_id)
        done = {}
        body = self._unseal_attachments(crypto.decrypt(self.keys, row["locked_payload"]), done)
        body = rewrite_legacy_uris(body, self.store.attachments_dir)
        # Its history becomes readable again with it; committed together by remove_lock.
        try:
            for v in self.store.version_bodies(note_id, locked=True):
                try:
                    plain = self._unseal_attachments(crypto.decrypt(self.keys, v["body"]), done)
                except ValueError:  # damaged: it could never be read
                    self.store.delete_version(v["id"])
                    continue
                self.store.set_version_body(v["id"], rewrite_legacy_uris(plain, self.store.attachments_dir), locked=False)
            meta = self.store.remove_lock(note_id, body)
        except Exception:
            self.store.db.rollback()
            raise
        return {"body": body, "meta": meta}

    def readVersion(self, version):
        """A version as the page shows it: one of a locked note decrypted, which needs the password."""
        if not version.get("locked"):
            return version
        if self.keys is None:
            raise PermissionError("locked")
        return dict(version, body=crypto.decrypt(self.keys, version["body"]))

    # ------------------------------------------- attachments of locked notes

    def _attachment_file(self, uri):
        """Path of a plain attachment the app stored itself, else None."""
        return file_path(uri, self.store.attachments_dir)

    def _locked_file(self, uri):
        if not uri.startswith(LOCKED_PREFIX):
            return None
        name = urllib.parse.unquote(uri[len(LOCKED_PREFIX):].split("?")[0])
        if name != os.path.basename(name) or not name.endswith(".locked"):
            return None
        return os.path.join(self.store.attachments_dir, name)

    def read_locked(self, uri):
        """Decrypted bytes of a locked attachment; needs the password to have been entered."""
        path = self._locked_file(uri)
        if path is None:
            raise ValueError(f"not a locked attachment: {uri}")
        if self.keys is None:
            raise PermissionError("locked")
        with open(path, "rb") as fh:
            return crypto.decrypt_bytes(self.keys, fh.read())

    @staticmethod
    def _plain_name(name):
        """Original file name of an attachment: without the random prefix and .locked."""
        name = name[:-len(".locked")] if name.endswith(".locked") else name
        return re.sub(r"^[0-9a-f]{12}-", "", name)

    def _write_locked(self, name, data):
        path = self._attachment_path(name) + ".locked"
        with open(path, "wb") as fh:
            fh.write(crypto.encrypt_bytes(self.keys, data))
        return LOCKED_PREFIX + urllib.parse.quote(os.path.basename(path))

    def _seal_attachments(self, body):
        """Encrypt the plain attachments a note body points at. Returns the body pointing at the
        encrypted copies and the plain files, which the caller removes once nothing else uses them."""
        originals = []

        def repl(m):
            uri = m.group(2)
            path = self._attachment_file(uri)
            sealed = self._sealed.get(uri)
            if sealed is None or not os.path.isfile(self._locked_file(sealed)):
                if path is None:
                    return m.group(0)
                with open(path, "rb") as fh:
                    sealed = self._sealed[uri] = self._write_locked(self._plain_name(os.path.basename(path)), fh.read())
            if path is not None and path not in originals:
                originals.append(path)
            return m.group(1) + sealed + m.group(3)

        return ATTACHMENT_REF.sub(repl, body), originals

    def _unseal_attachments(self, body, done=None):
        """The other way round, when a lock is removed. Encrypted files stay: a duplicate may use them.
        done maps encrypted files to the plain copies already made (shared by a note and its versions)."""
        done = {} if done is None else done

        def repl(m):
            uri = html.unescape(m.group(2))
            if self._locked_file(uri) is None:
                return m.group(0)
            if uri not in done:
                try:
                    data = self.read_locked(uri)
                except (OSError, ValueError):
                    return m.group(0)
                path = self._attachment_path(self._plain_name(uri.rsplit("/", 1)[1]))
                with open(path, "wb") as fh:
                    fh.write(data)
                done[uri] = file_uri(path)
            return m.group(1) + done[uri] + m.group(3)

        return ATTACHMENT_REF.sub(repl, body)

    def _discard_plain(self, paths):
        """Wipe plain attachments that were just encrypted, unless another note still shows them."""
        if not paths:
            return
        locked_bodies = []
        for row in self.store.locked_notes():
            try:
                locked_bodies.append(crypto.decrypt(self.keys, row["locked_payload"]))
            except ValueError:
                locked_bodies.append(None)  # unreadable: keep everything, to be safe
        for path in paths:
            name = os.path.basename(path)
            prefix = re.match(r"^[0-9a-f]{12}-", name)  # unique per stored file, however the URI spells it
            needle = prefix.group(0) if prefix else urllib.parse.quote(name)
            if self.store.references(needle) or any(b is None or needle in b for b in locked_bodies):
                continue
            wipe_file(path)

    def _locked_note(self, note_id):
        if note_id is None or self.keys is None:
            return False
        try:
            return bool(self.store.note_row(note_id)["locked"])
        except KeyError:
            return False
