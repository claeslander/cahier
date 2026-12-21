import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))

import secret_guard as g  # noqa: E402


class SecretGuardTest(unittest.TestCase):
    """A guarded secret is found in any file or message, and is never stored itself."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self._orig = g.GUARD_FILE
        g.GUARD_FILE = os.path.join(self.tmp.name, "secret-guard.json")
        g.add("Example-Secret-42!")

    def tearDown(self):
        g.GUARD_FILE = self._orig
        self.tmp.cleanup()

    def test_secret_is_not_stored(self):
        with open(g.GUARD_FILE, "rb") as fh:
            raw = fh.read()
        self.assertNotIn(b"Example", raw)
        self.assertEqual(oct(os.stat(g.GUARD_FILE).st_mode & 0o777), "0o600")

    def test_found_as_is_in_json_html_url_and_lowercase(self):
        for text in ["x Example-Secret-42! y", json.dumps({"p": "Example-Secret-42!"}),
                     "pw=Example-Secret-42%21", "example-secret-42!"]:
            self.assertTrue(g.find_personal(text.encode()), text)

    def test_other_text_passes(self):
        self.assertFalse(g.find_personal(b"Example-Secret-43! and nothing else"))

    def test_fingerprint_file_is_refused_under_any_name(self):
        with open(g.GUARD_FILE, "rb") as fh:
            raw = fh.read()
        data = g._load()
        self.assertTrue(g.check_blob("notes/backup.txt", raw, data))
        self.assertTrue(g.check_blob("x.py", b"KEY = '" + data["key"].encode() + b"'", data))

    def test_app_data_and_sessions_are_refused(self):
        data = g._load()
        self.assertTrue(g.check_blob("backup/notes.db", b"", data))
        self.assertTrue(g.check_blob("x.bin", b"SQLite format 3\x00rest", data))
        self.assertTrue(g.check_blob("a.txt", b"X-APPLE-WEBAUTH-TOKEN=" + b"a" * 30, data))
        self.assertFalse(g.check_blob("src/app.py", b"print('hello')", data))

    def test_locked_notes_and_their_versions_are_refused_even_encrypted(self):
        sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
        from cahier import crypto
        keys = crypto.Keys(b"k" * 32, b"m" * 32)
        data = g._load()
        self.assertTrue(g.check_blob("dump.json", crypto.encrypt(keys, "a version").encode(), data))
        self.assertTrue(g.check_blob("x.bin", crypto.encrypt_bytes(keys, b"photo"), data))
        self.assertTrue(g.check_blob("attachment/abc-photo.png.locked", b"", data))
        self.assertFalse(g.check_blob("src/cahier/crypto.py", b'MAGIC = b"DNLOCK1\\0"', data))


if __name__ == "__main__":
    unittest.main()
