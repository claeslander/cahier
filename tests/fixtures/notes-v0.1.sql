-- A notes database as version 0.1 (Notes for Debian, before migrations) left it: synthetic data,
-- made from that version's schema. tests/test_migrations.py opens it with today's Store.
-- The attachment files it links to are created by the test.
BEGIN TRANSACTION;
CREATE TABLE folders (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    parent_id   INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    is_default  INTEGER NOT NULL DEFAULT 0,
    created_at  REAL NOT NULL
);
INSERT INTO "folders" VALUES(1,'Notes',NULL,1,1700000000.0);
INSERT INTO "folders" VALUES(2,'Recipes',NULL,0,1700000001.0);
INSERT INTO "folders" VALUES(3,'Soups',2,0,1700000002.0);
CREATE TABLE imports (
    source       TEXT NOT NULL,
    external_id  TEXT NOT NULL,
    note_id      INTEGER NOT NULL,
    modified     REAL NOT NULL,
    PRIMARY KEY (source, external_id)
);
CREATE TABLE note_tags (
    note_id  INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag      TEXT NOT NULL,
    PRIMARY KEY (note_id, tag)
);
INSERT INTO "note_tags" VALUES(1,'errands');
INSERT INTO "note_tags" VALUES(2,'cooking');
CREATE TABLE notes (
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
INSERT INTO "notes" VALUES(1,1,'Shopping','Milk','<h1>Shopping</h1><ul class="checklist"><li data-checked="true">Milk</li><li>Bread</li></ul>','Shopping
Milk
Bread',NULL,1700000100.0,1700000200.0,1,0,NULL,NULL);
INSERT INTO "notes" VALUES(2,3,'Tomato soup','With a photo','<h1>Tomato soup</h1><div><img class="nt-img" src="file:///home/someone/.local/share/debian-notes/attachments/0123456789ab-soup%20photo.png"></div><div><a class="nt-file" href="file:///home/someone/.local/share/debian-notes/attachments/abcdef012345-recipe.pdf">recipe.pdf</a></div>','Tomato soup
With a photo','file:///home/someone/.local/share/debian-notes/attachments/0123456789ab-soup%20photo.png',1700000300.0,1700000400.0,0,0,NULL,NULL);
INSERT INTO "notes" VALUES(3,1,'Old idea','Gone','<h1>Old idea</h1><div>Gone</div>','Old idea
Gone',NULL,1700000500.0,1700000600.0,0,0,NULL,1700000700.0);
INSERT INTO "notes" VALUES(4,1,'Link elsewhere','','<h1>Link elsewhere</h1><div><a href="file:///home/someone/Documents/report.pdf">report</a></div>','Link elsewhere',NULL,1700000800.0,1700000900.0,0,0,NULL,NULL);
CREATE TABLE settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
INSERT INTO "settings" VALUES('sortBy','"title"');
INSERT INTO "settings" VALUES('lastNote','2');
INSERT INTO "settings" VALUES('textSize','16');
CREATE TABLE versions (
    id          INTEGER PRIMARY KEY,
    note_id     INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    created_at  REAL NOT NULL,
    reason      TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL,
    extra       TEXT
);
INSERT INTO "versions" VALUES(1,2,1700000350.0,'edit','Tomato soup','<h1>Tomato soup</h1><div><img class="nt-img" src="file:///home/someone/.local/share/debian-notes/attachments/0123456789ab-soup%20photo.png"></div>',NULL);
CREATE INDEX idx_versions_note ON versions(note_id, created_at);
CREATE INDEX idx_notes_folder ON notes(folder_id);
CREATE INDEX idx_tags_tag ON note_tags(tag);
COMMIT;
