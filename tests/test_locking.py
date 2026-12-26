import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))


from cahier import crypto  # noqa: E402
from cahier.api import Api  # noqa: E402
from cahier.attachments import LOCKED_PREFIX, file_path  # noqa: E402
from cahier.store import Store  # noqa: E402

crypto.derive.__defaults__ = (1000,)  # fast key derivation in tests
SECRET = b"SECRET-PHOTO-BYTES" * 100


class LockingTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(self.tmp.name)
        self.api = Api(None, self.store)
        self.api.setLockPassword("pw")

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def attachment(self, name="photo.png", data=SECRET):
        return self.api.saveAttachment(name, __import__("base64").b64encode(data).decode())["uri"]

    def note(self, body, title="Bank"):
        return self.store.create_note(self.store.default_folder_id(), body=body, title=title, plain="SECRETPIN")["id"]

    def files(self):
        return sorted(os.listdir(self.store.attachments_dir))

    def disk_contains(self, needle):
        for root, _dirs, names in os.walk(self.tmp.name):
            for name in names:
                with open(os.path.join(root, name), "rb") as fh:
                    if needle in fh.read():
                        return True
        return False

    def test_locking_encrypts_photos_and_leaves_no_plaintext(self):
        uri = self.attachment()
        body = f'<div>SECRETPIN 4821</div><div><img class="nt-img" src="{uri}" alt=""></div>'
        note_id = self.note(body)
        self.store.close()
        self.store = Store(self.tmp.name)  # the plaintext is in notes.db, as with a note from an earlier day
        self.api.store = self.store
        meta = self.api.lockNote(note_id, {"title": "Bank", "body": body})
        self.assertTrue(meta["locked"])
        self.assertFalse(self.disk_contains(b"SECRETPIN"))
        self.assertFalse(self.disk_contains(b"SECRET-PHOTO"))
        self.assertEqual(len(self.files()), 1)
        self.assertTrue(self.files()[0].endswith("-photo.png.locked"))
        opened = self.api.getNote(note_id)["body"]
        self.assertIn("SECRETPIN 4821", opened)
        locked_uri = opened.split('src="')[1].split('"')[0]
        self.assertTrue(locked_uri.startswith(LOCKED_PREFIX))
        self.assertEqual(self.api.read_locked(locked_uri), SECRET)
        self.api.closeLockedNotes()
        with self.assertRaises(PermissionError):
            self.api.read_locked(locked_uri)

    def test_photo_another_note_shows_stays(self):
        uri = self.attachment()
        body = f'<div><img src="{uri}"></div>'
        self.note(body, "Other")
        note_id = self.note(body)
        self.api.lockNote(note_id, {"title": "Bank", "body": body})
        self.assertEqual(len(self.files()), 2)  # the plain one (still used) and the encrypted copy

    def test_a_line_never_takes_the_place_of_the_title(self):
        nid = self.note("<h1>Bank</h1><div>SECRETPIN</div>")
        self.assertEqual(self.api.lockNote(nid, {"body": "<h1>Bank</h1>", "title": "Bank", "ownTitle": "heading"})["title"], "Bank")
        for own in ("", "line"):
            meta = self.api.saveNote(nid, {"body": "<div>SECRETPIN</div>", "title": "SECRETPIN", "ownTitle": own})
            self.assertEqual(meta["title"], "Bank")
        self.assertEqual(self.api.saveNote(nid, {"body": "<h1>Card</h1>", "title": "Card", "ownTitle": "heading"})["title"], "Card")
        other = self.note("<h1><br></h1><div>SECRETPIN</div>", title="SECRETPIN")
        self.assertEqual(self.api.lockNote(other, {"body": "", "title": "SECRETPIN", "ownTitle": ""})["title"], "")

    def test_attachments_added_to_a_locked_note_are_encrypted(self):
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>x</div>"})
        uri = self.api.saveAttachment("scan.pdf", "U0VDUkVULVBERg==", note_id)["uri"]
        self.assertTrue(uri.startswith(LOCKED_PREFIX))
        self.assertFalse(self.disk_contains(b"SECRET-PDF"))
        self.assertEqual(self.api.read_locked(uri), b"SECRET-PDF")

    def test_attachment_pasted_from_an_open_note_is_encrypted_on_save(self):
        uri = self.attachment()
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>x</div>"})
        pasted = {"title": "Bank", "body": f'<div><img src="{uri}"></div>'}
        meta = self.api.saveNote(note_id, pasted)
        locked_uri = meta["sealed"][uri]
        self.assertFalse(self.disk_contains(b"SECRET-PHOTO"))
        self.assertIn(locked_uri, self.api.getNote(note_id)["body"])
        self.assertEqual(self.api.read_locked(locked_uri), SECRET)
        # Typing went on before the page heard of it: the next save still names the plain file, now gone.
        self.assertEqual(self.api.saveNote(note_id, pasted)["sealed"], {uri: locked_uri})
        self.assertIn(locked_uri, self.api.getNote(note_id)["body"])
        self.assertEqual(len(self.files()), 1)
        self.assertNotIn("sealed", self.api.saveNote(note_id, {"title": "Bank", "body": f'<img src="{locked_uri}">'}))

    def test_attachment_pasted_from_a_note_that_keeps_it(self):
        uri = self.attachment()
        self.note(f'<img src="{uri}">', "Other")
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>x</div>"})
        self.api.saveNote(note_id, {"title": "Bank", "body": f'<img src="{uri}">'})
        self.assertEqual(len(self.files()), 2)  # the other note's own, and the encrypted copy
        self.assertNotIn(uri, self.api.getNote(note_id)["body"])

    def test_remove_lock_restores_body_and_files(self):
        uri = self.attachment()
        body = f'<div>Hello</div><div><a class="nt-file" href="{uri}">photo</a></div>'
        note_id = self.note(body)
        self.api.lockNote(note_id, {"title": "Bank", "body": body})
        res = self.api.removeLock(note_id)
        self.assertFalse(res["meta"]["locked"])
        self.assertIn("Hello", self.api.getNote(note_id)["body"])
        plain_uri = res["body"].split('href="')[1].split('"')[0]
        self.assertTrue(plain_uri.startswith("notes-file://attachment/"))
        with open(file_path(plain_uri, self.store.attachments_dir), "rb") as fh:
            self.assertEqual(fh.read(), SECRET)

    def test_password_change_reencrypts_attachments(self):
        uri = self.attachment()
        body = f'<img src="{uri}">'
        note_id = self.note(body)
        self.api.lockNote(note_id, {"title": "Bank", "body": body})
        self.assertTrue(self.api.changeLockPassword("pw", "new"))
        self.api.closeLockedNotes()
        self.assertFalse(self.api.unlock("pw"))
        self.assertTrue(self.api.unlock("new"))
        locked_uri = self.api.getNote(note_id)["body"].split('src="')[1].split('"')[0]
        self.assertEqual(self.api.read_locked(locked_uri), SECRET)
        self.assertFalse(any(f.endswith(".new") for f in self.files()))

    def test_failed_password_change_keeps_notes_readable(self):
        good = self.note("<div>first</div>")
        self.api.lockNote(good, {"title": "Bank", "body": "<div>first</div>"})
        bad = self.note("<div>second</div>")
        self.api.lockNote(bad, {"title": "Other", "body": "<div>second</div>"})
        self.store.update_locked_payload(bad, "damaged")
        self.store.commit()
        with self.assertRaises(ValueError):  # the damaged note can't be decrypted
            self.api.changeLockPassword("pw", "new")
        self.store.set_setting("unrelated", 1)  # a later commit must not save half a password change
        self.api.closeLockedNotes()
        self.assertTrue(self.api.unlock("pw"))
        self.assertEqual(self.api.getNote(good)["body"], "<div>first</div>")

    def test_unlock_encrypts_attachments_of_older_locked_notes(self):
        uri = self.attachment()
        body = f'<img src="{uri}">'
        note_id = self.note(body)
        self.store.set_locked(note_id, crypto.encrypt(self.api.keys, body))  # as locked by an older version
        self.api.closeLockedNotes()
        self.assertTrue(self.disk_contains(b"SECRET-PHOTO"))
        self.assertTrue(self.api.unlock("pw"))
        self.assertFalse(self.disk_contains(b"SECRET-PHOTO"))
        self.assertIn(LOCKED_PREFIX, self.api.getNote(note_id)["body"])


if __name__ == "__main__":
    unittest.main()


class LockedHistoryTest(LockingTest):
    """Versions of a locked note: encrypted like the note, never plaintext on disk."""

    def versions(self, note_id):
        return [self.api.noteVersion(v["id"]) for v in self.api.noteVersions(note_id)]

    def test_locking_encrypts_the_history_and_its_photos(self):
        uri = self.attachment()
        note_id = self.note("<div>x</div>")
        for body in (f'<div>SECRETPIN 1111</div><img src="{uri}">', "<div>SECRETPIN 2222</div>"):
            self.store.save_note(note_id, {"title": "Bank", "body": body})
            self.store.snapshot_current(note_id, "edit")
        self.store.save_note(note_id, {"title": "Bank", "body": "<div>now</div>"})
        self.store.commit()
        self.assertTrue(self.disk_contains(b"SECRETPIN"))
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>locked now</div>"})
        self.assertFalse(self.disk_contains(b"SECRETPIN"))
        self.assertFalse(self.disk_contains(b"SECRET-PHOTO"))
        old = self.versions(note_id)
        self.assertTrue(old and all(v["locked"] and v["title"] == "" for v in old))
        body = next(v["body"] for v in old if "SECRETPIN 1111" in v["body"])
        locked_uri = body.split('src="')[1].split('"')[0]
        self.assertEqual(self.api.read_locked(locked_uri), SECRET)
        self.api.closeLockedNotes()
        with self.assertRaises(PermissionError):
            self.api.noteVersion(old[0]["id"])
        self.assertTrue(self.api.unlock("pw"))
        self.assertEqual(self.versions(note_id)[0]["body"], old[0]["body"])

    def test_editing_a_locked_note_keeps_encrypted_versions(self):
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>SECRETPIN first</div>"})
        self.api.saveNote(note_id, {"title": "Bank", "body": "<div>SECRETPIN second</div>"})
        self.assertEqual([v["body"] for v in self.versions(note_id)], ["<div>SECRETPIN first</div>"])
        self.api.snapshotNote(note_id, "before-restore")
        self.assertEqual(self.versions(note_id)[0]["body"], "<div>SECRETPIN second</div>")
        self.store.close()
        self.store = Store(self.tmp.name)
        self.api.store = self.store
        self.assertFalse(self.disk_contains(b"SECRETPIN"))

    def test_password_change_and_removing_the_lock_take_the_history_along(self):
        uri = self.attachment()
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": f'<div>SECRETPIN old</div><img src="{uri}">'})
        self.api.saveNote(note_id, {"title": "Bank", "body": "<div>new</div>"})
        self.assertTrue(self.api.changeLockPassword("pw", "other"))
        self.api.closeLockedNotes()
        self.assertTrue(self.api.unlock("other"))
        self.assertIn("SECRETPIN old", self.versions(note_id)[0]["body"])
        self.api.removeLock(note_id)
        self.api.closeLockedNotes()
        old = self.versions(note_id)[0]  # readable without the password again
        self.assertFalse(old["locked"])
        self.assertIn("SECRETPIN old", old["body"])
        plain_uri = old["body"].split('src="')[1].split('"')[0]
        with open(file_path(plain_uri, self.store.attachments_dir), "rb") as fh:
            self.assertEqual(fh.read(), SECRET)

    def test_a_damaged_version_does_not_block_anything(self):
        note_id = self.note("<div>x</div>")
        self.api.lockNote(note_id, {"title": "Bank", "body": "<div>one</div>"})
        self.api.saveNote(note_id, {"title": "Bank", "body": "<div>two</div>"})
        vid = self.api.noteVersions(note_id)[0]["id"]
        self.store.set_version_body(vid, "damaged", locked=True)
        self.store.commit()
        self.assertTrue(self.api.changeLockPassword("pw", "new"))
        self.assertEqual(self.api.noteVersions(note_id), [])
        self.assertIn("two", self.api.getNote(note_id)["body"])
