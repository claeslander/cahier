"""The iCloud place: iCloud Notes on the web, laid over the app's window next to Local.

A native plugin: it needs the window (to lay a web view over it) and a browser profile of its own (to stay
signed in to Apple). Its page code (page.js) adds the place to the switch at the top left.
"""

import importlib.util
import os
import sys

_here = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("cahier_icloud_place", os.path.join(_here, "place.py"))
place_module = importlib.util.module_from_spec(_spec)
sys.modules["cahier_icloud_place"] = place_module
_spec.loader.exec_module(place_module)

_place = None


def activate(host):
    global _place
    # Notes copied from iCloud by the old import (the icloud-import branch) stay read-only and in iCloud's
    # place, not in Local; the store remembers this when the plugin is off.
    host.register_source("icloud", folders="icloud-folder", read_only=True)
    _place = place_module.ICloudPlace(host)
    for name in ("show", "hide", "freeze", "forgetFrozen", "state", "signOut"):
        host.register_method(name, getattr(_place, name))


def deactivate():
    global _place
    if _place is not None:
        _place.close()
        _place = None
