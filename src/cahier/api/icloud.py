"""Bridge methods for iCloud: the iCloud place, its import and sync."""

from gi.repository import GLib


class ICloudApi:
    # ---------------------------------------------------------------- iCloud

    def _icloud(self):
        if self._icloud_importer is None:
            from ..icloud import ICloudImporter
            self._icloud_importer = ICloudImporter(self.win, self.store, self.store.data_dir)
        return self._icloud_importer

    def icloudStart(self):
        self._icloud().start()

    def icloudSignIn(self):
        self._icloud().open_signin()

    def icloudScan(self):
        self._icloud().scan()

    def icloudImport(self, options):
        self._icloud().run_import(options)

    def icloudCancel(self):
        self._icloud().cancel()

    def icloudSignOut(self):
        self._icloud().sign_out()

    def icloudSyncNow(self):
        self._icloud().sync_now()

    def icloudOpenNote(self, note_id):
        self._icloud().open_note_on_web(note_id)

    def icloudNoteUrl(self, note_id):
        return self._icloud().note_url(note_id)

    def showICloudWeb(self, box, url=None):
        self.win.show_icloud_web(box, url)

    def modeChanged(self, mode):
        self.win.mode = mode

    def partsChanged(self, icloud_enabled):
        if not icloud_enabled:
            self.win.hide_icloud_web()

    def freezeICloudWeb(self):
        self.win.freeze_icloud_web()

    def forgetFrozenICloud(self):
        self.win.forget_frozen_icloud()

    def hideICloudWeb(self):
        self.win.hide_icloud_web()

    def icloudSetSync(self, changes):
        return self._icloud().set_sync_config(changes)

    def icloudSyncState(self):
        if self._icloud_importer is None and not (self.store.get_setting("icloud.sync") or {}).get("enabled"):
            return {"state": "off"}
        imp = self._icloud()
        return dict(imp.sync_state, enabled=imp.sync_config()["enabled"])

    def start_sync_if_enabled(self):
        cfg = self.store.get_setting("icloud.sync") or {}
        if cfg.get("enabled"):
            imp = self._icloud()
            imp.schedule()
            if int(cfg.get("interval") or 0) > 0:  # automatic mode also syncs at startup; manual mode waits
                GLib.timeout_add_seconds(5, lambda: (imp.sync_now(quiet=True), False)[1])
        return False
