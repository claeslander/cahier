"""Cahier's entry point: the GTK application, start-up and background mode."""

import contextlib
import html
import os
import re
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gio, GLib, Gtk  # noqa: E402

from . import APP_ID, APP_NAME, SLUG  # noqa: E402
from .attachments import clear_open_copies  # noqa: E402
from .paths import data_dir, env  # noqa: E402
from .store import Store  # noqa: E402
from .welcome import WELCOME_HTML  # noqa: E402
from .window import GTK_CSS, ICON_NAME, NotesWindow  # noqa: E402


class NotesApplication(Gtk.Application):
    def __init__(self):
        flags = Gio.ApplicationFlags.FLAGS_NONE
        if env("DATA_DIR"):
            flags |= Gio.ApplicationFlags.NON_UNIQUE
        super().__init__(application_id=APP_ID, flags=flags)
        self.window = None
        self.store = None
        self.start_hidden = False  # --background: started at login, window stays hidden until opened
        self.start_action = None  # "new-note": the page starts a new note once it has loaded

    def do_startup(self):
        Gtk.Application.do_startup(self)
        GLib.set_application_name(APP_NAME)
        GLib.set_prgname(SLUG)
        new_note = Gio.SimpleAction.new("new-note", None)
        new_note.connect("activate", lambda *_a: self.new_note())
        self.add_action(new_note)
        provider = Gtk.CssProvider()
        provider.load_from_data(GTK_CSS)
        Gtk.StyleContext.add_provider_for_screen(
            Gdk.Screen.get_default(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        )
        self.store = Store(data_dir())
        if self.store.get_setting("background"):
            set_autostart(True)  # keeps the login entry pointing at this launcher
        if self.store.first_run:
            text = re.sub(r"</(h1|h2|h3|div|li|tr|blockquote|ul|ol)>", "\n", WELCOME_HTML)
            text = html.unescape(re.sub(r"<[^>]+>", "", text))
            lines = [l.strip() for l in text.splitlines() if l.strip()]
            self.store.create_note(
                self.store.default_folder_id(), body=WELCOME_HTML, title=lines[0],
                snippet=" ".join(lines[1:])[:240], plain="\n".join(lines), tags=["welcome"],
            )

    def do_activate(self):
        if self.window is None:
            self.window = NotesWindow(self, self.store)
            self.window.connect("destroy", lambda *_: setattr(self, "window", None))
            if self.start_hidden:
                self.start_hidden = False
                return  # the (hidden) window keeps the app running until it is opened
        self.window.show_all()
        self.window.present()

    def new_note(self):
        """The launcher's New Note action: show the window with a new note."""
        if self.window is None:
            self.start_action = "new-note"
            self.activate()
            return
        self.window.show_all()
        self.window.present()
        self.window.eval_js("window.N && N.app && N.app.newNote && N.app.newNote()")

    def do_shutdown(self):
        clear_open_copies()
        if self.store:
            self.store.close()
        Gtk.Application.do_shutdown(self)


AUTOSTART = os.path.join(GLib.get_user_config_dir(), "autostart", APP_ID + ".desktop")


def set_autostart(enabled):
    """Start the app hidden at login (background mode), with the launcher this copy was started from."""
    if not enabled:
        with contextlib.suppress(FileNotFoundError):  # already off
            os.remove(AUTOSTART)
        return
    launcher = os.path.realpath(sys.argv[0]) if os.path.basename(sys.argv[0]) == SLUG else SLUG
    os.makedirs(os.path.dirname(AUTOSTART), exist_ok=True)
    with open(AUTOSTART, "w", encoding="utf-8") as fh:
        fh.write("[Desktop Entry]\nType=Application\nName=" + APP_NAME + " (background)\n"
                 f"Exec={launcher} --background\nIcon={ICON_NAME}\nNoDisplay=true\n"
                 "X-GNOME-Autostart-enabled=true\n")


def pack_plugin(folder):
    """cahier --pack-plugin <folder>: check a plugin and zip it for installing or publishing."""
    from .plugins import ManifestError, pack
    try:
        path, digest = pack(os.path.abspath(folder))
    except ManifestError as exc:
        print(f"{folder}: {exc}", file=sys.stderr)
        return 1
    print(f"{path}\nsha256 {digest}")
    return 0


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--pack-plugin":
        return pack_plugin(sys.argv[2])
    app = NotesApplication()
    flags = {"--background", "--new-note"}
    argv = [a for a in sys.argv if a not in flags]
    app.start_hidden = "--background" in sys.argv
    if "--new-note" in sys.argv:
        app.register(None)
        if app.get_is_remote():  # already running: ask that instance
            app.activate_action("new-note", None)
            return 0
        app.start_action = "new-note"
    return app.run(argv)

