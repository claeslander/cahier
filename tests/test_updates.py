import json
import os
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from gi.repository import GLib  # noqa: E402

from cahier.store import Store  # noqa: E402
from cahier.updates import DAY, UpdateCheck, as_tuple, changes, read_release  # noqa: E402

RELEASE = json.dumps({"tag_name": "v0.10.0", "body": "- Links: type `/link`\n  in a note.\n- Faster.\n\nThanks!"})


class UpdatesTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(folder.name)
        self.addCleanup(self.store.close)
        self.found = []

    def check(self, fetch=lambda: RELEASE, version="0.9.2"):
        """Run one check to its end; returns whether it asked."""
        update = UpdateCheck(self.store, self.found.append, fetch=fetch, version=version)
        asked = update.check()
        context = GLib.MainContext.default()
        timer = threading.Timer(5, context.wakeup)
        timer.start()
        end = time.monotonic() + 5
        while update._asking and time.monotonic() < end:
            context.iteration(True)
        timer.cancel()
        self.assertFalse(update._asking, "no answer")
        self.update = update
        return asked

    def test_versions_compare_by_number(self):
        self.assertGreater(as_tuple("v0.10.0"), as_tuple("0.9.9"))
        for bad in ("", None, "1.2", "1.2.3-beta", "1.2.3/../x"):
            self.assertIsNone(as_tuple(bad))

    def test_changes_are_the_list_items(self):
        self.assertEqual(changes("Intro\n- One\n  more\n- `Two`\n"), ["One more", "Two"])
        self.assertEqual(changes(None), [])

    def test_an_answer_that_is_no_release_is_refused(self):
        for data in ("[]", "{}", '{"tag_name": "nightly"}', "<html>"):
            with self.assertRaises(ValueError):
                read_release(data)

    def test_a_newer_version_is_told_and_remembered(self):
        self.assertTrue(self.check())
        self.assertEqual(self.found, [{"version": "0.10.0", "changes": ["Links: type /link in a note.", "Faster."],
                                       "current": "0.9.2", "url": "https://github.com/claeslander/cahier/releases/tag/v0.10.0"}])
        self.assertFalse(self.check(), "asked twice in a day")
        self.assertEqual(self.update.known()["version"], "0.10.0")

    def test_nothing_after_updating_or_skipping(self):
        self.check(version="0.10.0")
        self.assertEqual(self.found, [None])
        older = UpdateCheck(self.store, self.found.append, version="0.9.2")
        older.skip("0.10.0")
        self.assertIsNone(older.known())

    def test_asks_again_after_a_day(self):
        self.check()
        self.store.set_setting("updates.checkedAt", time.time() - DAY - 1)
        self.assertTrue(self.check())

    def test_turned_off_it_never_asks_and_tells_nothing(self):
        self.check()
        self.store.set_setting("updateCheck", False)
        self.store.set_setting("updates.checkedAt", 0)
        self.assertFalse(self.check(fetch=lambda: self.fail("asked")))
        self.assertIsNone(self.update.known())

    def test_offline_it_asks_again_later(self):
        def offline():
            raise OSError("no network")
        self.assertTrue(self.check(fetch=offline))
        self.assertEqual(self.found, [])
        self.assertTrue(self.check())


if __name__ == "__main__":
    unittest.main()
