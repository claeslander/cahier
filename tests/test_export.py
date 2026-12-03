import base64
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from cahier.api import Api, safe_name as _safe_name  # noqa: E402
from cahier.store import Store  # noqa: E402


class ExportAllTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(os.path.join(self.tmp.name, "data"))
        self.api = Api(None, self.store)
        self.out = os.path.join(self.tmp.name, "out")
        os.makedirs(self.out)

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_safe_names(self):
        self.assertEqual(_safe_name('a/b:c*?"<>|d', "x"), "a b c d")
        self.assertEqual(_safe_name("..", "x"), "x")
        self.assertEqual(_safe_name("../../etc", "x"), "etc")
        self.assertEqual(_safe_name("  Note.  ", "x"), "Note")
        self.assertEqual(_safe_name("", "New Note"), "New Note")

    def test_writes_notes_in_folders_with_their_attachments(self):
        name = self.api._begin_export(self.out)
        root = os.path.join(self.out, name)
        uri = self.api.saveAttachment("my photo.png", base64.b64encode(b"PNG").decode())["uri"]
        rel = self.api.exportWrite(["Work", "Plans"], "Trip", "md", f"![]({uri})\n", 1700000000)
        self.assertEqual(rel, os.path.join("Work", "Plans", "Trip.md"))
        with open(os.path.join(root, rel), encoding="utf-8") as fh:
            text = fh.read()
        self.assertNotIn("file://", text)
        link = text[len("![]("):-2]
        self.assertTrue(link.startswith("../../attachments/"))
        from urllib.parse import unquote
        with open(os.path.normpath(os.path.join(root, "Work", "Plans", unquote(link))), "rb") as fh:
            self.assertEqual(fh.read(), b"PNG")
        self.assertEqual(int(os.path.getmtime(os.path.join(root, rel))), 1700000000)

    def test_same_titles_get_numbers_and_new_exports_new_folders(self):
        self.api._begin_export(self.out)
        a = self.api.exportWrite([], "Groceries", "html", "<p>1</p>")
        b = self.api.exportWrite([], "groceries", "html", "<p>2</p>")
        self.assertEqual((a, b), ("Groceries.html", "groceries 2.html"))
        second = self.api._begin_export(self.out)
        self.assertTrue(second.endswith(" 2"))

    def test_no_writing_outside_an_export(self):
        with self.assertRaises(ValueError):
            self.api.exportWrite([], "x", "md", "")
        self.api._begin_export(self.out)
        with self.assertRaises(ValueError):
            self.api.exportWrite([], "x", "sh", "")
        rel = self.api.exportWrite(["..", "../.."], "../../escape", "md", "")
        self.assertFalse(rel.startswith(".."))


if __name__ == "__main__":
    unittest.main()
