"""Productivity: the open to-dos of every note, with their dates, for the Tasks view. Read from the notes
themselves (cahier.notetext); nothing is stored apart from the notes."""

from cahier import notetext

_store = None


def activate(host):
    global _store
    _store = host.store
    host.register_method("tasks", tasks)


def deactivate():
    global _store
    _store = None


def tasks():
    """Every unticked checklist item in notes not in the trash (locked ones can't be read):
    [{noteId, title, text, due, index}], index counting the note's checklist items from 0, due the
    item's earliest date ("YYYY-MM-DD") or None."""
    out = []
    rows = _store.db.execute("SELECT id, title, body FROM notes WHERE deleted_at IS NULL AND NOT locked ORDER BY updated_at DESC")
    for r in rows:
        index = 0
        for line in notetext.lines(r["body"]):
            if not line.checklist:
                continue
            if not line.checked and line.text:
                out.append({"noteId": r["id"], "title": r["title"], "text": line.words or line.text,
                            "due": min(line.dates) if line.dates else None, "index": index})
            index += 1
    return out
