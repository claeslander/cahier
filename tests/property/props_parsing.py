"""Property-based tests (Hypothesis) for the code that reads untrusted input: Apple's note format,
plugin manifests, attachment links and file names. Run by tools/check with the development tools'
Python (.venv), which has Hypothesis: python -m unittest discover -s tests/property -p 'props_*.py'."""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from hypothesis import given, settings, strategies as st  # noqa: E402

from cahier import applenotes as an  # noqa: E402
from cahier.api.export import safe_name  # noqa: E402
from cahier.attachments import file_path, file_uri, rewrite_legacy_uris  # noqa: E402
from cahier.plugins.manifest import ManifestError, validate  # noqa: E402

json_values = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats(allow_nan=False) | st.text(max_size=30),
    lambda inner: st.lists(inner, max_size=4) | st.dictionaries(st.text(max_size=12), inner, max_size=4),
    max_leaves=20)
MANIFEST_KEYS = ["id", "name", "version", "api", "runtime", "main", "script", "styles", "permissions", "activation",
                 "contributes", "homepage", "description"]


class AppleNotesDecoder(unittest.TestCase):
    @settings(max_examples=400)
    @given(st.binary(max_size=300))
    def test_garbage_is_refused_with_value_error_only(self, data):
        try:
            an.parse_note_store(data)
        except ValueError:
            pass

    @settings(max_examples=300)
    @given(st.binary(max_size=300))
    def test_tables_of_garbage_never_crash(self, data):
        try:
            an.table_to_html(data)
        except ValueError:
            pass


class Manifests(unittest.TestCase):
    @settings(max_examples=500)
    @given(st.dictionaries(st.sampled_from(MANIFEST_KEYS), json_values, max_size=10))
    def test_any_json_gives_a_manifest_or_a_clear_error(self, data):
        base = {"id": "org.example.t", "name": "T", "version": "1.0.0", "api": 1}
        try:
            validate(dict(base, **data))
        except ManifestError:
            pass

    @settings(max_examples=300)
    @given(json_values)
    def test_contributes_of_any_shape(self, contributes):
        try:
            validate({"id": "org.example.t", "name": "T", "version": "1.0.0", "api": 1, "main": "m.js",
                      "contributes": contributes})
        except ManifestError:
            pass


class Links(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        for name in ("0123456789ab-a.png", "abcdef012345-b c.pdf"):
            open(os.path.join(self.dir, name), "w").close()

    def tearDown(self):
        self.tmp.cleanup()

    @settings(max_examples=500)
    @given(st.text(max_size=80) | st.builds(lambda s: "notes-file://attachment/" + s, st.text(max_size=60))
           | st.builds(lambda s: "file://" + s, st.text(max_size=60)))
    def test_a_link_never_points_outside_the_attachments_folder(self, uri):
        path = file_path(uri, self.dir)
        if path is not None:
            self.assertEqual(os.path.dirname(os.path.realpath(path)), os.path.realpath(self.dir))

    @settings(max_examples=300)
    @given(st.text(max_size=200))
    def test_rewriting_old_links_twice_changes_nothing_more(self, text):
        once = rewrite_legacy_uris(text, self.dir)
        self.assertEqual(rewrite_legacy_uris(once, self.dir), once)
        if "file://" not in text:
            self.assertEqual(once, text)

    @given(st.sampled_from(["0123456789ab-a.png", "abcdef012345-b c.pdf"]))
    def test_a_stored_file_round_trips(self, name):
        self.assertEqual(file_path(file_uri(name), self.dir), os.path.join(self.dir, name))


class FileNames(unittest.TestCase):
    @settings(max_examples=500)
    @given(st.text(max_size=100))
    def test_export_names_are_always_safe(self, title):
        name = safe_name(title, "Note")
        self.assertTrue(name)
        self.assertFalse(set(name) & set('\\/:*?"<>|'))
        self.assertFalse(any(ord(c) < 32 for c in name))
        self.assertEqual(name, name.strip(". "))


if __name__ == "__main__":
    unittest.main()
