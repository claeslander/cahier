"""What the desktop looks like, so the app's default style ("System") can follow it: the window buttons
and which side they are on, the interface fonts, the accent colour, high contrast, and the icons of
the desktop's icon theme. The "Classic" style ignores all of this except fonts' fallbacks.

Read from GTK where GTK knows (decoration layout, font: these follow any desktop, not only GNOME) and
from GNOME's settings where only GNOME has them (accent colour, high contrast).
"""

import re

from gi.repository import Gio, Gtk

# libadwaita's accent colours, by the names org.gnome.desktop.interface accent-color uses.
ACCENTS = {
    "blue": "#3584e4", "teal": "#2190a4", "green": "#3a944a", "yellow": "#c88800", "orange": "#ed5b00",
    "red": "#e62d42", "pink": "#d56199", "purple": "#9141ac", "slate": "#6f8396",
}
BUTTONS = {"close", "minimize", "maximize"}
ICON_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}-symbolic$")


def _settings(schema_id):
    source = Gio.SettingsSchemaSource.get_default()
    schema = source.lookup(schema_id, True) if source else None
    return Gio.Settings.new(schema_id) if schema else None, schema


def _get(settings_schema, key, default=None):
    settings, schema = settings_schema
    if settings is None or not schema.has_key(key):
        return default
    return settings.get_value(key).unpack()


def parse_layout(layout):
    """"appmenu:close" -> {"left": [], "right": ["close"]}; only the buttons the page draws."""
    left, _, right = (layout or "").partition(":")
    pick = lambda side: [b for b in (x.strip() for x in side.split(",")) if b in BUTTONS]
    return {"left": pick(left), "right": pick(right)}


def parse_font(name):
    """"Cantarell 11" -> ("Cantarell", 11); "Noto Sans Bold 10" -> ("Noto Sans", 10)."""
    m = re.match(r"^(.*?)[ ,]+(\d+(?:\.\d+)?)$", (name or "").strip())
    family, size = (m.group(1), float(m.group(2))) if m else ((name or "").strip(), 11.0)
    family = re.sub(r"\s+(Bold|Italic|Oblique|Light|Medium|Regular|Semi-Bold|Semibold|Condensed)\b", "", family, flags=re.I)
    return family.strip(), size


class DesktopLook:
    """Calls on_change(look) when any of it changes."""

    def __init__(self, on_change):
        self._on_change = on_change
        self._interface = _settings("org.gnome.desktop.interface")
        self._a11y = _settings("org.gnome.desktop.a11y.interface")
        self._gtk = Gtk.Settings.get_default()
        for settings, _schema in (self._interface, self._a11y):
            if settings is not None:
                settings.connect("changed", lambda *_a: self._changed())
        for prop in ("gtk-decoration-layout", "gtk-font-name", "gtk-icon-theme-name"):
            self._gtk.connect("notify::" + prop, lambda *_a: self._changed())

    def _changed(self):
        self._on_change(self.read())

    def read(self):
        font, size = parse_font(self._gtk.get_property("gtk-font-name"))
        mono, _ = parse_font(_get(self._interface, "monospace-font-name", "Monospace 11"))
        accent = _get(self._interface, "accent-color", "blue")
        return {
            "buttons": parse_layout(self._gtk.get_property("gtk-decoration-layout")),
            "font": font, "fontSize": size, "mono": mono,
            "accent": ACCENTS.get(accent, ACCENTS["blue"]),
            "highContrast": bool(_get(self._a11y, "high-contrast", False)),
            "animations": bool(_get(self._interface, "enable-animations", True)),
            "iconTheme": self._gtk.get_property("gtk-icon-theme-name") or "",
        }


def theme_icons(names):
    """The symbolic icons of the desktop's icon theme that exist, of the names asked for."""
    theme = Gtk.IconTheme.get_default()
    return [n for n in names if isinstance(n, str) and ICON_NAME.match(n) and theme.has_icon(n)]


def icon_file(name):
    """(bytes, mime) of a symbolic icon of the desktop's theme, as SVG when the theme has one."""
    if not ICON_NAME.match(name or ""):
        return None
    info = Gtk.IconTheme.get_default().lookup_icon(name, 16, Gtk.IconLookupFlags.FORCE_SVG)
    path = info.get_filename() if info else None
    if not path:
        return None
    with open(path, "rb") as fh:
        data = fh.read()
    return data, "image/svg+xml" if path.endswith(".svg") else "image/png"
