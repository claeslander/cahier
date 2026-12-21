"""The database schema and its numbered migrations: each step runs once, in order (Store.migrate)."""

from ..attachments import rewrite_legacy_uris


SCHEMA = """
CREATE TABLE IF NOT EXISTS folders (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    parent_id   INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    is_default  INTEGER NOT NULL DEFAULT 0,
    created_at  REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
    id                  INTEGER PRIMARY KEY,
    folder_id           INTEGER NOT NULL REFERENCES folders(id),
    title               TEXT NOT NULL DEFAULT '',
    snippet             TEXT NOT NULL DEFAULT '',
    body                TEXT NOT NULL DEFAULT '',
    plain               TEXT NOT NULL DEFAULT '',
    thumbnail           TEXT,
    created_at          REAL NOT NULL,
    updated_at          REAL NOT NULL,
    pinned              INTEGER NOT NULL DEFAULT 0,
    locked              INTEGER NOT NULL DEFAULT 0,
    locked_payload      TEXT,
    deleted_at          REAL
);
CREATE TABLE IF NOT EXISTS note_tags (
    note_id  INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag      TEXT NOT NULL,
    PRIMARY KEY (note_id, tag)
);
CREATE TABLE IF NOT EXISTS settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS imports (
    source       TEXT NOT NULL,
    external_id  TEXT NOT NULL,
    note_id      INTEGER NOT NULL,
    modified     REAL NOT NULL,
    PRIMARY KEY (source, external_id)
);
CREATE TABLE IF NOT EXISTS versions (
    id          INTEGER PRIMARY KEY,
    note_id     INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    created_at  REAL NOT NULL,
    reason      TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL,
    extra       TEXT
);
CREATE INDEX IF NOT EXISTS idx_versions_note ON versions(note_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
CREATE INDEX IF NOT EXISTS idx_tags_tag ON note_tags(tag);
"""


def _migrate_attachment_links(store):
    """Notes stored photos and files as file:// URIs with the full path to the data folder; they now
    use notes-file://attachment/<name>, which works wherever the folder is (attachments.py)."""
    db, folder = store.db, store.attachments_dir
    for table, column in (("notes", "body"), ("notes", "thumbnail"), ("versions", "body")):
        rows = db.execute(f"SELECT id, {column} FROM {table} WHERE {column} LIKE '%file://%'").fetchall()
        for row in rows:
            new = rewrite_legacy_uris(row[1], folder)
            if new != row[1]:
                db.execute(f"UPDATE {table} SET {column} = ? WHERE id = ?", (new, row[0]))


def _add_plugin_data(store):
    """Each plugin's own key-value storage (plugins/host.py). Values are JSON."""
    store.db.execute("""CREATE TABLE IF NOT EXISTS plugin_data (
        plugin_id  TEXT NOT NULL,
        key        TEXT NOT NULL,
        value      TEXT NOT NULL,
        PRIMARY KEY (plugin_id, key)
    )""")


def _add_locked_versions(store):
    """Versions of locked notes are kept, encrypted: body holds the encrypted payload when locked is 1."""
    if "locked" not in [r[1] for r in store.db.execute("PRAGMA table_info(versions)")]:
        store.db.execute("ALTER TABLE versions ADD COLUMN locked INTEGER NOT NULL DEFAULT 0")


# Numbered schema and data migrations, run once each, in order, inside one transaction per step.
# PRAGMA user_version holds the number of the last one done. Never edit or remove a step that has
# shipped: add a new one. Version 1 is the schema as it was before migrations existed.
MIGRATIONS = [
    (1, None),
    (2, _migrate_attachment_links),
    (3, _add_plugin_data),
    (4, _add_locked_versions),
]
SCHEMA_VERSION = MIGRATIONS[-1][0]
