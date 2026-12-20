"""The methods the page calls through the bridge (N.call), one mixin per area."""

import json

from ..updates import UpdateCheck
from .export import ExportApi, safe_name
from .files import FilesApi
from .locking import LockingApi
from .notes import NotesApi
from .plugins import PluginsApi
from .updates import UpdatesApi
from .window import WindowApi

__all__ = ["Api", "safe_name"]


class Api(NotesApi, LockingApi, FilesApi, ExportApi, WindowApi, PluginsApi, UpdatesApi):
    """Every public method is callable from the page as N.call(name, ...args); the bridge registers
    them in the "core" scope, which only the app's own page can use (see bridge.py)."""

    def __init__(self, window, store):
        self.win = window
        self.store = store
        self.keys = None  # session keys while locked notes are open
        self._sealed = {}  # plain attachment URI -> its encrypted copy's, while locked notes are open
        self._export = None  # the export of all notes being written
        self.plugins = None  # the PluginHost, set by the window
        self.updates = UpdateCheck(store, lambda info: window.eval_js(f"window.N && N.onUpdate && N.onUpdate({json.dumps(info)})"))
