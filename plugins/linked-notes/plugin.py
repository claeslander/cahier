"""Linked Notes: the links between notes, read from the notes themselves (cahier.notetext), for the
backlinks under a note and the graph. Nothing is stored apart from the notes."""

import re

from cahier import notetext

_store = None


def activate(host):
    global _store
    _store = host.store
    host.register_method("graph", graph)
    host.register_method("backlinks", backlinks)
    host.register_method("mentions", mentions)
    host.register_method("resolve", resolve)


def deactivate():
    global _store
    _store = None


def _notes():
    """Notes not in the trash: (id, title, folder_id, body), locked ones without their body."""
    return _store.db.execute(
        "SELECT id, title, folder_id, CASE WHEN locked THEN '' ELSE body END AS body FROM notes"
        " WHERE deleted_at IS NULL").fetchall()


def graph():
    """Every note and the links between them, with tags: {nodes: [{id, title, folderId, tags}], links: [[a, b]]}."""
    rows = _notes()
    ids = {r["id"] for r in rows}
    tags = {}
    for t in _store.db.execute("SELECT note_id, tag FROM note_tags"):
        tags.setdefault(t["note_id"], []).append(t["tag"])
    links = []
    for r in rows:
        links += [[r["id"], to] for to in notetext.links(r["body"]) if to in ids and to != r["id"]]
    nodes = [{"id": r["id"], "title": r["title"], "folderId": r["folder_id"], "tags": tags.get(r["id"], [])} for r in rows]
    return {"nodes": nodes, "links": links}


def backlinks(note_id):
    """The notes linking to this one, each with the lines that hold the link: [{id, title, lines: [text]}]."""
    out = []
    for r in _notes():
        if r["id"] == note_id:
            continue
        found = [line.text for line in notetext.lines(r["body"]) if note_id in line.links]
        if found:
            out.append({"id": r["id"], "title": r["title"], "lines": found[:5]})
    return out


def mentions(note_id):
    """Notes that name this note's title without linking to it: [{id, title, lines: [text]}]."""
    row = _store.db.execute("SELECT title FROM notes WHERE id = ?", (note_id,)).fetchone()
    title = (row["title"] if row else "").strip()
    if len(title) < 3:
        return []  # a very short title would be found everywhere
    word = re.compile(r"(?<!\w)" + re.escape(title) + r"(?!\w)", re.I)
    out = []
    for r in _notes():
        if r["id"] == note_id or not word.search(r["body"]):
            continue
        lines = [line for line in notetext.lines(r["body"]) if word.search(line.text)]
        if any(note_id in line.links for line in lines) or not lines:
            continue
        out.append({"id": r["id"], "title": r["title"], "lines": [line.text for line in lines[:5]]})
    return out


def resolve(titles):
    """Note ids by title, case ignored, for turning [[Title]] into links: {title: id}; the newest note wins."""
    wanted = {t.lower(): t for t in titles}
    out = {}
    for r in _store.db.execute("SELECT id, title FROM notes WHERE deleted_at IS NULL ORDER BY updated_at"):
        t = (r["title"] or "").lower()
        if t in wanted:
            out[wanted[t]] = r["id"]
    return out
