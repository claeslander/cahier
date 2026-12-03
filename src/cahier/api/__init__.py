"""The methods the page calls through the bridge (N.call), one mixin per area."""

from .export import ExportApi, safe_name
from .files import FilesApi
from .icloud import ICloudApi
from .locking import LockingApi
from .notes import NotesApi
from .plugins import PluginsApi
from .window import WindowApi

__all__ = ["Api", "safe_name"]


class Api(NotesApi, LockingApi, FilesApi, ExportApi, ICloudApi, WindowApi, PluginsApi):
    """Every public method is callable from the page as N.call(name, ...args); the bridge registers
    them in the "core" scope, which only the app's own page can use (see bridge.py)."""

    def __init__(self, window, store):
        self.win = window
        self.store = store
        self.keys = None  # session keys while locked notes are open
        self._icloud_importer = None
        self._export = None  # the export of all notes being written
        self.plugins = None  # the PluginHost, set by the window
