"""Bridge methods for the plugin system. Only the app's own page can call these (bridge.py); the page
calls them on a plugin's behalf after checking that plugin's permissions (web/js/plugins.js), and the
host checks them again."""

import os

from ..plugins.manifest import ManifestError


class PluginsApi:
    # ------------------------------------------------------------- managing

    def pluginList(self):
        return self.plugins.list()

    def pluginSetEnabled(self, plugin_id, enabled, trust=False):
        return self.plugins.set_enabled(plugin_id, bool(enabled), bool(trust))

    def pluginReload(self):
        for plugin in list(self.plugins.plugins.values()):
            self.plugins.deactivate_native(plugin)
        self.plugins.discover()
        self.plugins.activate_all()
        return self.plugins.list()

    def pluginAddFolder(self):
        """Developer mode: load a plugin from a folder of your own."""
        folder = self.win.choose_folder("Load Plugin from Folder", "_Load") if self.win else None
        if not folder:
            return None
        try:
            described = self.plugins.add_dev_folder(folder)
        except ManifestError as exc:
            raise ValueError(f"{os.path.basename(folder)}: {exc}") from None
        self.plugins.activate_all()
        return described

    def pluginRemoveFolder(self, folder):
        plugin = next((p for p in self.plugins.plugins.values() if p.folder == folder), None)
        if plugin is not None:
            self.plugins.deactivate_native(plugin)
        self.plugins.remove_dev_folder(folder)
        return self.plugins.list()

    def pluginInstallFile(self):
        """Install a plugin from a .zip the user picks. It starts off: its permissions show first."""
        paths = self.win.choose_open_paths("Install Plugin", "_Install", "plugin") if self.win else []
        if not paths:
            return None
        try:
            return self.plugins.install_archive(paths[0])
        except (ManifestError, ValueError, OSError) as exc:
            raise ValueError(f"{os.path.basename(paths[0])}: {exc}") from None

    def pluginRemove(self, plugin_id):
        self.plugins.remove(plugin_id)
        return self.plugins.list()

    def pluginOpenFolder(self):
        os.makedirs(self.plugins.user_dir, exist_ok=True)
        from gi.repository import GLib, Gtk
        Gtk.show_uri_on_window(self.win, GLib.filename_to_uri(self.plugins.user_dir), Gtk.get_current_event_time())

    # ------------------------------------------------ services for plugins

    def pluginStorageGet(self, plugin_id, key=None):
        return self.plugins.storage_get(plugin_id, key)

    def pluginStorageSet(self, plugin_id, key, value):
        self.plugins.storage_set(plugin_id, key, value)

    def pluginStorageDelete(self, plugin_id, key):
        self.plugins.storage_delete(plugin_id, key)

    def pluginFetch(self, plugin_id, url, options=None):
        return self.plugins.fetch(plugin_id, url, options)

    def pluginNotify(self, plugin_id, title, body=""):
        self.plugins.notify(plugin_id, title, body)

    def pluginPickFiles(self, plugin_id, options=None):
        return self.plugins.pick_files(plugin_id, options)

    def pluginPickFolder(self, plugin_id, options=None):
        return self.plugins.pick_folder(plugin_id, options)
