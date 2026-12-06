"""Settings, and each plugin's own stored values."""

import json
import sys


class Settings:
    """Part of Store (store/__init__.py): self.db is its connection."""

    def settings(self):
        out = {}
        for r in self.db.execute("SELECT key, value FROM settings"):
            try:
                out[r["key"]] = json.loads(r["value"])
            except ValueError:  # a damaged setting falls back to its default, and says so
                print(f"Setting {r['key']} is damaged and is ignored", file=sys.stderr)
        return out

    def get_setting(self, key, default=None):
        r = self.db.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        if r is None:
            return default
        try:
            return json.loads(r["value"])
        except ValueError:
            return default

    def set_setting(self, key, value):
        self.db.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json.dumps(value)),
        )
        self.db.commit()

    # ------------------------------------------------------------ plugin data

    PLUGIN_VALUE_MAX = 1 << 20  # 1 MB per value
    PLUGIN_KEYS_MAX = 1000

    def plugin_data(self, plugin_id, key=None):
        """One value (None if unset), or with key=None all of a plugin's values as a dict."""
        if key is not None:
            r = self.db.execute("SELECT value FROM plugin_data WHERE plugin_id = ? AND key = ?", (plugin_id, key)).fetchone()
            return json.loads(r["value"]) if r else None
        return {r["key"]: json.loads(r["value"]) for r in
                self.db.execute("SELECT key, value FROM plugin_data WHERE plugin_id = ?", (plugin_id,))}

    def set_plugin_data(self, plugin_id, key, value):
        if not isinstance(key, str) or not 0 < len(key) <= 200:
            raise ValueError("A storage key is text of 1 to 200 characters")
        text = json.dumps(value)
        if len(text) > self.PLUGIN_VALUE_MAX:
            raise ValueError("A stored value can be at most 1 MB")
        exists = self.db.execute("SELECT 1 FROM plugin_data WHERE plugin_id = ? AND key = ?", (plugin_id, key)).fetchone()
        if not exists and self.db.execute("SELECT count(*) FROM plugin_data WHERE plugin_id = ?",
                                          (plugin_id,)).fetchone()[0] >= self.PLUGIN_KEYS_MAX:
            raise ValueError("A plugin can store at most 1000 values")
        self.db.execute("INSERT INTO plugin_data (plugin_id, key, value) VALUES (?, ?, ?)"
                        " ON CONFLICT(plugin_id, key) DO UPDATE SET value = excluded.value", (plugin_id, key, text))
        self.db.commit()

    def delete_plugin_data(self, plugin_id, key=None):
        if key is None:
            self.db.execute("DELETE FROM plugin_data WHERE plugin_id = ?", (plugin_id,))
        else:
            self.db.execute("DELETE FROM plugin_data WHERE plugin_id = ? AND key = ?", (plugin_id, key))
        self.db.commit()
