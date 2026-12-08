"""Cahier: a fast, private notes app for Linux."""

__version__ = "0.2.1"

APP_ID = "io.github.claeslander.Cahier"
APP_NAME = "Cahier"
SLUG = "cahier"  # command, data folder, prgname

# Every module imports from gi.repository: the versions are fixed here, once, before any of them.
import gi  # noqa: E402

for _name, _version in (("Gtk", "3.0"), ("Gdk", "3.0"), ("GdkPixbuf", "2.0"), ("WebKit2", "4.1")):
    gi.require_version(_name, _version)
