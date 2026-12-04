"""Reads the structure of a stored note: its lines (blocks), the notes it links to and its checklist items
with their dates. The formats are the core's (web/js/convert.js): <a class="nt-note-link" href="note:12">,
<time class="nt-date" datetime="2026-12-10">, <ul class="checklist"><li data-checked="true">."""

import html.parser
import re

NOTE_HREF = re.compile(r"^note:(\d+)$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BLOCKS = {"div", "p", "li", "h1", "h2", "h3", "pre", "blockquote", "td"}


class Line:
    __slots__ = ("text", "words", "links", "dates", "checklist", "checked", "tag")

    def __init__(self, tag, checklist=False, checked=False):
        self.tag = tag
        self.text = ""
        self.words = ""      # the text without its dates
        self.links = []      # ids of the notes this line links to
        self.dates = []      # "YYYY-MM-DD" of its dates
        self.checklist = checklist
        self.checked = checked


class _Parser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.lines = []
        self.stack = []          # open block lines, innermost last
        self.lists = []          # for each open list: is it a checklist
        self.in_date = False

    def _line(self):
        return self.stack[-1] if self.stack else None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("ul", "ol"):
            self.lists.append("checklist" in (a.get("class") or "").split())
        elif tag in BLOCKS:
            in_checklist = tag == "li" and bool(self.lists) and self.lists[-1]
            line = Line(tag, in_checklist, a.get("data-checked") == "true")
            self.lines.append(line)
            self.stack.append(line)
        elif tag == "a":
            m = NOTE_HREF.match(a.get("href") or "")
            if m and self._line() is not None:
                self._line().links.append(int(m.group(1)))
        elif tag == "time":
            when = a.get("datetime") or ""
            if DATE.match(when) and self._line() is not None:
                self._line().dates.append(when)
                self.in_date = True
        elif tag == "br" and self._line() is not None:
            self._line().text += " "
            self._line().words += " "

    def handle_endtag(self, tag):
        if tag == "time":
            self.in_date = False
        elif tag in ("ul", "ol") and self.lists:
            self.lists.pop()
        elif tag in BLOCKS:
            while self.stack:
                if self.stack.pop().tag == tag:
                    break

    def handle_data(self, data):
        line = self._line()
        if line is None:
            line = Line("div")
            self.lines.append(line)
            self.stack.append(line)
        line.text += data
        if not self.in_date:
            line.words += data


def lines(body):
    """The note's lines, in order, with their text squeezed to single spaces."""
    p = _Parser()
    p.feed(body or "")
    p.close()
    for line in p.lines:
        line.text = " ".join(line.text.split())
        line.words = " ".join(line.words.split())
    return p.lines


def links(body):
    """The ids of the notes this body links to, each once, in order."""
    seen = []
    for line in lines(body):
        for n in line.links:
            if n not in seen:
                seen.append(n)
    return seen
