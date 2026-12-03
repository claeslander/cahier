import os
import re
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, os.path.join(ROOT, "src"))

from cahier import __version__  # noqa: E402


class VersionTest(unittest.TestCase):
    """The version is written in several places; tools/release updates them together."""

    def read(self, *parts):
        with open(os.path.join(ROOT, *parts), encoding="utf-8") as fh:
            return fh.read()

    def test_meson_has_the_same_version(self):
        self.assertEqual(re.search(r"^  version: '([^']+)',", self.read("meson.build"), re.M).group(1), __version__)

    def test_news_has_a_section_for_it(self):
        self.assertRegex(self.read("NEWS.md"), rf"(?m)^## {re.escape(__version__)} \(")

    def test_appstream_names_it(self):
        self.assertIn(f'<release version="{__version__}"', self.read("data", "io.github.claeslander.Cahier.metainfo.xml"))


if __name__ == "__main__":
    unittest.main()
