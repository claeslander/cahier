"""The page tests' look for a locked note's text in what the app leaves behind (tests/page/run.py)."""

import importlib.util
import os
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("page_run", os.path.join(HERE, "page", "run.py"))
page_run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page_run)


class Leaks(unittest.TestCase):
    def test_finds_the_secret_in_files_and_output(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(page_run.leaks(folder, "nothing here"), [])
            for name, coding in (("a.db", "utf-8"), ("b.db", "utf-16-le")):
                with open(os.path.join(folder, name), "wb") as fh:
                    fh.write(b"\0\1" + page_run.SECRET.encode(coding) + b"\0")
            self.assertEqual(sorted(page_run.leaks(folder, f"[web] {page_run.SECRET}")), ["a.db", "b.db", "the app's output"])


if __name__ == "__main__":
    unittest.main()
