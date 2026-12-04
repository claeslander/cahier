"""The structure of stored notes as plugins read it: lines, links, checklist items and dates."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from cahier import notetext  # noqa: E402


class NoteTextTest(unittest.TestCase):
    def test_links_in_order_once(self):
        body = '<h1>T</h1><div>see <a class="nt-note-link" href="note:4">Four</a>, <a href="note:9">x</a> and <a href="note:4">4</a></div>' \
               '<div><a href="https://example.org">web</a> <a href="note:abc">bad</a></div>'
        self.assertEqual(notetext.links(body), [4, 9])

    def test_checklist_items_with_their_dates(self):
        body = '<ul class="checklist"><li data-checked="true">done</li><li>Pay <time class="nt-date" datetime="2026-12-10">' \
               'Thu 10 Dec</time> now<br>please<ul class="checklist"><li>nested</li></ul></li></ul><ul><li>plain</li></ul>'
        items = [(line.words, line.checklist, line.checked, line.dates) for line in notetext.lines(body) if line.tag == "li"]
        self.assertEqual(items, [("done", True, True, []), ("Pay now please", True, False, ["2026-12-10"]),
                                 ("nested", True, False, []), ("plain", False, False, [])])

    def test_bad_dates_and_broken_html(self):
        lines = notetext.lines('<div><time datetime="tomorrow">x</time> <b>unclosed <div>next')
        self.assertEqual([line.dates for line in lines], [[], []])
        self.assertEqual(notetext.lines(""), [])


if __name__ == "__main__":
    unittest.main()
