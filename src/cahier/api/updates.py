"""Bridge methods for telling about a new version of Cahier (updates.py)."""

from ..paths import env


class UpdatesApi:
    def checkForUpdates(self):
        """The newer version known already, or None; a later answer from GitHub arrives as N.onUpdate(info)."""
        if not (env("TEST") or env("SNAPSHOT")):
            self.updates.check()
        return self.updates.known()

    def skipUpdate(self, version):
        self.updates.skip(version)
