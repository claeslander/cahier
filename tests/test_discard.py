import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from debian_notes.app import Api  # noqa: E402
from debian_notes.store import Store  # noqa: E402


class DiscardEmptyNoteTest(unittest.TestCase):
    """Leaving a note the page thinks is empty must never erase a note that held something."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(self.tmp.name)
        self.api = Api(None, self.store)
        self.folder = self.store.default_folder_id()

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def save(self, note_id, body, plain):
        self.store.save_note(note_id, {"title": plain.split("\n")[0], "body": body, "plain": plain,
                                       "snippet": "", "tags": [], "thumbnail": None})

    def test_new_untouched_note_is_erased(self):
        nid = self.store.create_note(self.folder)["id"]
        self.assertIsNone(self.api.discardEmptyNote(nid))
        self.assertIsNone(self.store.db.execute("SELECT id FROM notes WHERE id = ?", (nid,)).fetchone())

    def test_note_with_saved_text_goes_to_recently_deleted(self):
        nid = self.store.create_note(self.folder)["id"]
        self.save(nid, "<h1>fixen</h1><div>knop werkt niet</div>", "fixen\nknop werkt niet")
        meta = self.api.discardEmptyNote(nid)
        self.assertIsNotNone(meta)
        row = self.store.note_row(nid)
        self.assertIsNotNone(row["deleted_at"])
        self.assertIn("knop werkt niet", row["body"])

    def test_note_with_only_a_photo_is_kept(self):
        nid = self.store.create_note(self.folder)["id"]
        self.save(nid, '<div><img class="nt-img" src="file:///x.png"></div>', "")
        self.assertIsNotNone(self.api.discardEmptyNote(nid))

    def test_text_in_an_older_version_is_kept(self):
        nid = self.store.create_note(self.folder)["id"]
        self.save(nid, "<h1>fixen</h1>", "fixen")
        self.store.snapshot_current(nid, "edit")
        self.save(nid, "<h1><br></h1>", "")
        self.assertIsNotNone(self.api.discardEmptyNote(nid))
        self.assertIsNotNone(self.store.note_row(nid)["deleted_at"])


if __name__ == "__main__":
    unittest.main()
