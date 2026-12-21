import os
import re
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from cahier import store as store_module  # noqa: E402
from cahier.attachments import file_path, file_uri, rewrite_legacy_uris  # noqa: E402
from cahier.paths import migrate_legacy_data  # noqa: E402
from cahier.store import SCHEMA_VERSION, Store  # noqa: E402


class LegacyDataTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = os.path.join(self.tmp.name, "debian-notes")
        self.new = os.path.join(self.tmp.name, "cahier")

    def tearDown(self):
        self.tmp.cleanup()

    def make_old(self):
        st = Store(self.old)
        # A note as the old app stored it: a file:// link with the full path to the old folder.
        name = "0123456789ab-photo one.png"
        with open(os.path.join(st.attachments_dir, name), "wb") as fh:
            fh.write(b"PNG")
        uri = "file://" + os.path.join(st.attachments_dir, name).replace(" ", "%20")
        body = f'<div>Hi</div><div><img class="nt-img" src="{uri}"></div>'
        nid = st.create_note(st.default_folder_id(), body=body, title="Hi", plain="Hi")["id"]
        st.db.execute("UPDATE notes SET thumbnail = ? WHERE id = ?", (uri, nid))
        st.db.execute("PRAGMA user_version = 0")  # as the app before migrations left it
        st.commit()
        st.close()
        return nid, uri

    def test_copies_and_keeps_the_old_folder(self):
        nid, uri = self.make_old()
        self.assertTrue(migrate_legacy_data(self.new, self.old))
        self.assertTrue(os.path.isfile(os.path.join(self.old, "notes.db")))  # old copy left alone
        self.assertFalse(os.path.exists(self.new + ".migrating"))
        st = Store(self.new)
        try:
            row = st.note_row(nid)
            self.assertNotIn("\"file://", row["body"])
            self.assertIn(file_uri("0123456789ab-photo one.png"), row["body"])
            self.assertEqual(row["thumbnail"], file_uri("0123456789ab-photo one.png"))
            self.assertIsNotNone(file_path(row["thumbnail"], st.attachments_dir))
            self.assertEqual(st.schema_version(), SCHEMA_VERSION)
        finally:
            st.close()
        old = sqlite3.connect(os.path.join(self.old, "notes.db"))
        self.assertIn(uri, old.execute("SELECT body FROM notes WHERE id = ?", (nid,)).fetchone()[0])
        old.close()

    def test_folder_without_notes_is_filled(self):
        """WebKit may have made the new folder already (named after the program): the copy still runs."""
        self.make_old()
        os.makedirs(os.path.join(self.new, "storage"))
        self.assertTrue(migrate_legacy_data(self.new, self.old))
        self.assertTrue(os.path.isfile(os.path.join(self.new, "notes.db")))
        self.assertTrue(os.path.isdir(os.path.join(self.new, "attachments")))
        self.assertTrue(os.path.isdir(os.path.join(self.new, "storage")))
        self.assertFalse(os.path.exists(self.new + ".migrating"))

    def test_does_nothing_twice_or_without_old_data(self):
        self.assertFalse(migrate_legacy_data(self.new, self.old))
        self.make_old()
        self.assertTrue(migrate_legacy_data(self.new, self.old))
        self.assertFalse(migrate_legacy_data(self.new, self.old))


class FixtureUpgradeTest(unittest.TestCase):
    """A database as version 0.1 left it (tests/fixtures/notes-v0.1.sql) opens with today's Store, every
    migration runs, and nothing is lost."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        folder = self.tmp.name
        db = sqlite3.connect(os.path.join(folder, "notes.db"))
        with open(os.path.join(os.path.dirname(__file__), "fixtures", "notes-v0.1.sql"), encoding="utf-8") as fh:
            db.executescript(fh.read())
        db.close()
        os.makedirs(os.path.join(folder, "attachments"))
        for name in ("0123456789ab-soup photo.png", "abcdef012345-recipe.pdf"):
            with open(os.path.join(folder, "attachments", name), "wb") as fh:
                fh.write(b"data")
        self.store = Store(folder)

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_everything_is_still_there(self):
        st = self.store
        self.assertEqual(st.schema_version(), SCHEMA_VERSION)
        notes = {n["id"]: n for n in st.notes()}
        # Note 3 was moved to Recently Deleted in 2023: older than 30 days, so it is emptied on opening.
        self.assertEqual(sorted(notes), [1, 2, 4])
        self.assertEqual(notes[1]["title"], "Shopping")
        self.assertTrue(notes[1]["pinned"])
        self.assertEqual(notes[1]["tags"], ["errands"])
        self.assertEqual([f["name"] for f in st.folders()], ["Notes", "Recipes", "Soups"])
        self.assertEqual(st.get_setting("sortBy"), "title")
        self.assertEqual(len(st.versions(2)), 1)

    def test_links_to_stored_files_are_by_name_and_resolve(self):
        st = self.store
        body = st.note_row(2)["body"]
        self.assertNotIn('"file://', body)
        for uri in re.findall(r'(?:src|href)="([^"]+)"', body):
            self.assertIsNotNone(file_path(uri, st.attachments_dir), uri)
        self.assertEqual(st.note_row(2)["thumbnail"], file_uri("0123456789ab-soup photo.png"))
        version = st.version(st.versions(2)[0]["id"])
        self.assertNotIn('"file://', version["body"])
        self.assertIn("file:///home/someone/Documents/report.pdf", st.note_row(4)["body"])  # not ours: untouched

    def test_new_tables_work(self):
        self.store.set_plugin_data("org.example.x", "k", [1])
        self.assertEqual(self.store.plugin_data("org.example.x", "k"), [1])


class LinkTest(unittest.TestCase):
    def test_rewrites_only_files_that_exist_here(self):
        with tempfile.TemporaryDirectory() as d:
            open(os.path.join(d, "aaaaaaaaaaaa-x.png"), "wb").close()
            text = ('<img src="file:///home/someone/.local/share/debian-notes/attachments/aaaaaaaaaaaa-x.png">'
                    '<a href="file:///home/someone/Documents/report.pdf">r</a>'
                    '<img src="file:///old/attachments/bbbbbbbbbbbb-gone.png">')
            out = rewrite_legacy_uris(text, d)
            self.assertIn('src="notes-file://attachment/aaaaaaaaaaaa-x.png"', out)
            self.assertIn("file:///home/someone/Documents/report.pdf", out)
            self.assertIn("file:///old/attachments/bbbbbbbbbbbb-gone.png", out)

    def test_file_path_stays_in_the_folder(self):
        with tempfile.TemporaryDirectory() as d:
            for uri in ("notes-file://attachment/..%2Fnotes.db", "notes-file://attachment/../x",
                        "notes-file://attachment/", "https://example.com/x.png"):
                self.assertIsNone(file_path(uri, d), uri)


class SchemaTest(unittest.TestCase):
    def test_newer_database_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            Store(d).close()
            db = sqlite3.connect(os.path.join(d, "notes.db"))
            db.execute(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")
            db.commit()
            db.close()
            with self.assertRaises(RuntimeError):
                Store(d)

    def test_versions_of_before_get_marked_plain(self):
        with tempfile.TemporaryDirectory() as d:
            st = Store(d)
            n = st.create_note(st.default_folder_id(), title="a", body="<div>a</div>")["id"]
            st.add_version(n, "edit", "a", "<div>a</div>")
            st.db.execute("ALTER TABLE versions DROP COLUMN locked")  # as a database of 0.3.5 has it
            st.db.execute("PRAGMA user_version = 3")
            st.commit()
            st.close()
            st = Store(d)
            self.assertEqual([(v["title"], v["locked"]) for v in st.versions(n)], [("a", False)])
            st.close()

    def test_failed_step_is_rolled_back(self):
        def boom(st):
            st.db.execute("UPDATE notes SET title = 'changed'")
            raise ValueError("boom")

        with tempfile.TemporaryDirectory() as d:
            st = Store(d)
            st.create_note(st.default_folder_id(), title="kept")
            st.close()
            saved = list(store_module.MIGRATIONS)
            store_module.MIGRATIONS.append((SCHEMA_VERSION + 1, boom))
            store_module.SCHEMA_VERSION += 1
            try:
                with self.assertRaises(ValueError):
                    Store(d)
            finally:
                store_module.MIGRATIONS[:] = saved
                store_module.SCHEMA_VERSION = saved[-1][0]
            st = Store(d)
            self.assertEqual([n["title"] for n in st.notes()], ["kept"])
            self.assertEqual(st.schema_version(), SCHEMA_VERSION)
            st.close()


class SourceTest(unittest.TestCase):
    def test_linked_notes_are_read_only(self):
        with tempfile.TemporaryDirectory() as d:
            st = Store(d)
            local = st.create_note(st.default_folder_id(), title="mine")["id"]
            linked = st.save_imported_note("mirror", "rec-1", st.default_folder_id(), {"title": "theirs"}, 1, 1)
            st.commit()
            self.assertEqual(st.note_meta(linked)["source"], None, "an unknown source is just a note")
            st.register_source("mirror", "mirror-folder")
            metas = {n["id"]: n for n in st.notes()}
            self.assertEqual((metas[local]["source"], metas[local]["readOnly"]), (None, False))
            self.assertEqual((metas[linked]["source"], metas[linked]["readOnly"]), ("mirror", True))
            self.assertTrue(st.is_read_only(linked))
            st.close()
            st = Store(d)  # remembered while its plugin is off
            self.assertTrue(st.is_read_only(linked))
            st.register_source("example", read_only=False)
            other = st.save_imported_note("example", "x", st.default_folder_id(), {"title": "x"}, 1, 1)
            self.assertFalse(st.is_read_only(other))
            self.assertEqual(st.note_meta(other)["source"], "example")
            st.close()


if __name__ == "__main__":
    unittest.main()
