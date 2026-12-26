"""The GTK window: one WebKit view showing the app's page (cahier://app/), and everything around it
that needs the desktop: window dragging, theme, dialogs, printing, closing."""

import json
import os
import sys
import urllib.parse

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2  # noqa: E402

from . import APP_NAME  # noqa: E402
from .api import Api  # noqa: E402
from .bridge import Bridge  # noqa: E402
from .look import DesktopLook, icon_file  # noqa: E402
from .paths import PACKAGE_DIR, env, webkit_dirs  # noqa: E402
from .plugins import PluginHost  # noqa: E402
from .scheme import APP_URI, Schemes, is_app_uri, is_plugin_frame_uri  # noqa: E402
from .spelling import installed_dictionaries, link_bundled_dictionaries, spelling_languages  # noqa: E402

DEBUG = bool(env("DEBUG"))
DRAG_THRESHOLD = 4
ICON_NAME = "io.github.claeslander.Cahier"

GTK_CSS = b"""
.notes-titlebar { min-height: 0; padding: 0; margin: 0; border: none; background: none; box-shadow: none; }
window.notes-window { background: transparent; }
window.notes-window decoration { border-radius: 10px; border: none;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.30), 0 0 0 1px rgba(0, 0, 0, 0.10); }
/* Same shadow geometry when unfocused: GTK sizes the window's shadow margin from it, so a different
   blur/offset would resize and shift the window on every focus change. Only the strength changes. */
window.notes-window decoration:backdrop { box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.08); }
window.notes-window.maximized decoration { border-radius: 0; }
"""

def _keep_icloud_on(store):
    """iCloud used to be part of the app; now it is a plugin that starts off. An installation that had it set
    up keeps it, once. (Only the one installation of before the plugin needs this: see ROADMAP.md.)"""
    icloud = "io.github.claeslander.cahier.icloud"
    enabled = store.get_setting("plugins.enabled", {}) or {}
    if icloud not in enabled and store.get_setting("icloud.configured") and store.get_setting("icloudEnabled", True) is not False:
        enabled[icloud] = True
        store.set_setting("plugins.enabled", enabled)


class NotesWindow(Gtk.ApplicationWindow):
    def __init__(self, app, store):
        super().__init__(application=app, title=APP_NAME)
        self.store = store
        self.api = Api(self, store)
        self.drag_regions = {"areas": [], "exclude": []}
        self._press = None
        self._closing = False
        self._closed = False
        self._quitting = False
        self._close_timer = 0
        self._iface_settings = None
        self._picture = None       # a still picture of the window while the page reloads

        self._setup_window(store)
        ucm = self._setup_bridge()
        self._setup_webview(store, ucm)
        self._setup_plugins(store)
        self._connect_signals()
        self.plugins.activate_all()  # now that the window is set up: native plugins hook into it
        self.schemes.index_hook = self._page_with_plugins  # index.html, with native plugins' page code
        self.webview.load_uri(APP_URI + "index.html")

    def _setup_window(self, store):
        """The toplevel: its icon, a transparent background for rounded corners, size, and no title bar of
        its own (the page draws one)."""
        self.set_icon_name(ICON_NAME)
        if not Gtk.IconTheme.get_default().has_icon(ICON_NAME):
            # Running from a source checkout: load the icon straight from data/.
            src_icon = os.path.join(PACKAGE_DIR, "..", "..", "data", "icons", ICON_NAME + ".svg")
            if os.path.exists(src_icon):
                try:
                    self.set_icon_from_file(src_icon)
                except GLib.Error as exc:  # no SVG loader (librsvg2-common): a window without its icon still works
                    print(f"Window icon not loaded: {exc.message}", file=sys.stderr)
        self.get_style_context().add_class("notes-window")
        # A transparent toplevel lets the page draw its own rounded corners.
        screen = self.get_screen()
        visual = screen.get_rgba_visual()
        self.rounded = bool(visual and screen.is_composited())
        if self.rounded:
            # The window background is made transparent through CSS (GTK_CSS). Not app-paintable: that
            # would also stop GTK from drawing the shadow area, which then shows up as a black border.
            self.set_visual(visual)
        self.set_default_size(int(store.get_setting("window.width", 1180)), int(store.get_setting("window.height", 760)))
        if store.get_setting("window.maximized", False):
            self.maximize()

        titlebar = Gtk.Box()
        titlebar.get_style_context().add_class("notes-titlebar")
        titlebar.set_size_request(-1, 0)
        self.set_titlebar(titlebar)

    def _setup_bridge(self):
        """The bridge between Python and the page, and the content manager that carries its messages."""
        self.bridge = Bridge(self.eval_js)
        self.bridge.register_object(self.api, "core")
        ucm = WebKit2.UserContentManager()
        ucm.register_script_message_handler("bridge")
        ucm.connect("script-message-received::bridge", self._on_message)
        # The bridge token goes to the app's own top frame only, never to a plugin's frame (bridge.py).
        ucm.add_script(WebKit2.UserScript.new(
            self.bridge.top_frame_script(), WebKit2.UserContentInjectedFrames.TOP_FRAME,
            WebKit2.UserScriptInjectionTime.START, None, None))
        return ucm

    def _setup_webview(self, store, ucm):
        """The web view that shows the page, locked down to the app's own schemes, with spelling."""
        data, cache = webkit_dirs(store.data_dir)
        manager = WebKit2.WebsiteDataManager(base_data_directory=data, base_cache_directory=cache)
        context = WebKit2.WebContext.new_with_website_data_manager(manager)
        self.webview = WebKit2.WebView(web_context=context, user_content_manager=ucm)
        settings = self.webview.get_settings()
        # The page comes from cahier://app/ and reaches files only through the app's schemes (scheme.py).
        settings.set_allow_file_access_from_file_urls(False)
        settings.set_allow_universal_access_from_file_urls(False)
        settings.set_javascript_can_access_clipboard(True)
        settings.set_enable_developer_extras(DEBUG)
        settings.set_enable_write_console_messages_to_stdout(DEBUG)
        settings.set_enable_back_forward_navigation_gestures(False)

        ctx = self.webview.get_context()
        ctx.set_spell_checking_enabled(True)
        link_bundled_dictionaries()
        self.schemes = Schemes(ctx, self.api)

    def _setup_plugins(self, store):
        """The plugin host and the schemes it serves; test-only bridge methods for the page tests."""
        ctx = self.webview.get_context()
        _keep_icloud_on(store)
        self.plugins = PluginHost(store, self.bridge, self)
        self.api.plugins = self.plugins
        self.schemes.extra["plugin"] = self.plugins.serve  # cahier://plugin/<id>/<file>
        # cahier://app/__icon/<name>-symbolic: an icon of the desktop's theme, for the System style.
        self.schemes.extra["icon"] = lambda path: icon_file(path.lstrip("/").split("/")[0])
        self.look = DesktopLook(lambda look: self.eval_js(f"window.N && N.onDesktopLook && N.onDesktopLook({json.dumps(look)})"))
        if env("TEST"):  # page tests set what the plugins' file pickers answer (tests/page/run.py)
            self.bridge.register("testKey", self._test_key)
            self.bridge.register("testFocus", self._test_focus)
            self.bridge.register("testDrag", lambda on: self._own_window_opens() if on else self._on_own_window_closed())
            fixtures = os.environ["CAHIER_FIXTURES"]
            self.bridge.register("testSetPick", lambda name: setattr(self.plugins, "test_pick", os.path.join(fixtures, name)))
        ctx.set_spell_checking_languages(spelling_languages(GLib.get_language_names(), installed_dictionaries()))

    def _connect_signals(self):
        """The view's and the window's events, and the layout: the page with room for a place's own view."""
        self.webview.connect("decide-policy", self._on_decide_policy)
        self.webview.connect("context-menu", self._on_context_menu)
        self.webview.connect("context-menu-dismissed", self._on_own_window_closed)
        self._own_window_open = False
        self._own_window_serial = 0
        # Dragging text or a file out of a note takes the focus from the window too, until it is dropped.
        self.webview.connect("drag-begin", lambda *_: self._own_window_opens())
        self.webview.connect("drag-end", self._on_own_window_closed)
        self.webview.connect("button-press-event", self._on_button_press)
        self.webview.connect("button-release-event", self._on_button_release)
        self.webview.connect("motion-notify-event", self._on_motion)
        self.webview.connect("load-changed", self._on_load_changed)
        # The page fills the window; a plugin's place can lay a view of its own over part of it (iCloud).
        self.overlay = Gtk.Overlay()
        self.overlay.add(self.webview)
        self.add(self.overlay)
        self.text_focused = False  # the page reports whether a text field (the note, search) has focus
        self.place = "local"  # the place shown, and the order of the places at the top left (placeChanged)
        self.places = ["local"]
        self.theme = "light"
        self.theme_listeners = []  # plugins: called with "light" or "dark" when the appearance changes
        self.close_listeners = []  # plugins: called when the window closes for good

        self._watch_system_theme()
        self.apply_theme(self._initial_theme())

        self.connect("delete-event", self._on_delete)
        # Window level, before the focused view: also works while typing in a place's own view.
        self.connect("key-press-event", self._on_key_press)
        self.connect("notify::is-active", self._on_active_changed)
        self.connect("window-state-event", self._on_window_state)

    # ---------------------------------------------------------------- bridge

    def _on_message(self, _ucm, result):
        self.bridge.handle(result.get_js_value().to_string())


    def _on_key_press(self, _widget, event):
        """Ctrl+Left / Ctrl+Right: the place to the left or right in the switch at the top left. Ctrl+Tab (with
        or without Shift): the next or previous place, round. Ctrl+Q: quit. Ctrl+,: settings."""
        mods = event.state & Gtk.accelerator_get_default_mod_mask()
        ctrl = Gdk.ModifierType.CONTROL_MASK
        if mods == ctrl and event.keyval in (Gdk.KEY_q, Gdk.KEY_Q):
            self.quit_app()
            return True
        if mods == ctrl and event.keyval == Gdk.KEY_comma:
            self.eval_js("window.N && N.app && N.app.openSettings()")  # also while typing in a place's view
            return True
        if len(self.places) < 2 or self.place not in self.places:
            return False
        at = self.places.index(self.place)
        if event.keyval in (Gdk.KEY_Tab, Gdk.KEY_ISO_Left_Tab, Gdk.KEY_KP_Tab) and mods in (ctrl, ctrl | Gdk.ModifierType.SHIFT_MASK):
            step = -1 if mods & Gdk.ModifierType.SHIFT_MASK else 1
            self._show_place(self.places[(at + step) % len(self.places)])
            return True
        if mods != ctrl or event.keyval not in (Gdk.KEY_Left, Gdk.KEY_Right) or self.text_focused:
            return False  # typing: Ctrl+Left/Right move the cursor a word, as in any text field
        to = at + (-1 if event.keyval == Gdk.KEY_Left else 1)
        if not 0 <= to < len(self.places):
            return False  # no place that way: the key does what it normally does (jump a word)
        self._show_place(self.places[to])
        return True

    def _show_place(self, place):
        self.eval_js(f"window.N && N.app && N.app.setMode({json.dumps(place)})")

    def _page_with_plugins(self, html):
        """index.html with the page code of turned-on native plugins, which run in the page with full trust.
        The page's security policy names exactly these files, so nothing else can be added to the page."""
        scripts, styles, bases = [], [], []
        for plugin_id, page, page_styles in self.plugins.page_assets():
            base = "cahier://plugin/" + urllib.parse.quote(plugin_id) + "/"
            bases.append(base)
            scripts += [base + "/".join(urllib.parse.quote(p) for p in path.split("/")) for path in page]
            styles += [base + "/".join(urllib.parse.quote(p) for p in path.split("/")) for path in page_styles]
        if not scripts and not styles:
            return html
        html = html.replace("script-src 'self';", "script-src 'self' " + " ".join(scripts) + ";", 1)
        html = html.replace("font-src 'self' data:;", "font-src 'self' data: " + " ".join(bases) + ";", 1)  # fonts its styles use
        tags = "".join(f'<link rel="stylesheet" href="{s}">\n' for s in styles)
        tags += "".join(f'<script src="{s}"></script>\n' for s in scripts)
        return html.replace('<script src="js/app.js"></script>', tags + '<script src="js/app.js"></script>', 1)

    def _test_key(self, name, shift=False, ctrl=False):
        """Page tests: a key event built like the keyboard's (keyval, hardware keycode, keyboard device) and
        handed to GTK's event loop, so it passes everything between the keyboard and the page: the window's
        handlers, WebKit's key mapping, then the page."""
        if not self.webview.has_focus():  # keys go to the widget with GTK's keyboard focus; only move it once
            self.present()
            self.webview.grab_focus()
        keyval = Gdk.keyval_from_name(name)
        keys = Gdk.Keymap.get_for_display(self.get_display()).get_entries_for_keyval(keyval)[1]
        if not keys:
            raise RuntimeError(f"No key on this keyboard gives {name}")
        device = self.get_display().get_default_seat().get_keyboard()
        for kind in (Gdk.EventType.KEY_PRESS, Gdk.EventType.KEY_RELEASE):
            ev = Gdk.Event.new(kind)
            ev.key.window = self.get_window()
            ev.key.send_event = 0
            ev.key.time = Gtk.get_current_event_time()
            ev.key.keyval = keyval
            ev.key.hardware_keycode = keys[0].keycode
            ev.key.group = keys[0].group
            ev.key.state = (Gdk.ModifierType.SHIFT_MASK if shift else 0) | (Gdk.ModifierType.CONTROL_MASK if ctrl else 0)
            ev.set_device(device)
            Gtk.main_do_event(ev)

    def _test_focus(self, focused):
        """Page tests: the window gets or loses the keyboard focus, as GTK hears it from the desktop."""
        ev = Gdk.Event.new(Gdk.EventType.FOCUS_CHANGE)
        ev.focus_change.window = self.get_window()
        ev.focus_change.in_ = int(focused)
        Gtk.main_do_event(ev)

    def take_start_action(self):
        """What the launcher asked for on start ("new-note"), once."""
        app = self.get_application()
        action, app.start_action = getattr(app, "start_action", None), None
        return action

    def eval_js(self, script):
        if hasattr(self.webview, "evaluate_javascript"):
            self.webview.evaluate_javascript(script, -1, None, None, None, None, None)
        else:
            self.webview.run_javascript(script, None, None, None)

    # --------------------------------------------------------------- theming

    def _watch_system_theme(self):
        source = Gio.SettingsSchemaSource.get_default()
        schema = source.lookup("org.gnome.desktop.interface", True) if source else None
        if schema and schema.has_key("color-scheme"):
            self._iface_settings = Gio.Settings.new("org.gnome.desktop.interface")
            self._iface_settings.connect("changed::color-scheme", self._on_system_theme_changed)

    def system_theme(self):
        forced = env("THEME")
        if forced in ("light", "dark"):
            return forced
        if self._iface_settings is not None:
            return "dark" if self._iface_settings.get_string("color-scheme") == "prefer-dark" else "light"
        name = Gtk.Settings.get_default().get_property("gtk-theme-name") or ""
        return "dark" if "dark" in name.lower() else "light"

    def _initial_theme(self):
        pref = self.store.get_setting("appearance", "system")
        return pref if pref in ("light", "dark") else self.system_theme()

    def _on_system_theme_changed(self, *_):
        self.eval_js(f"window.N && N.onSystemTheme && N.onSystemTheme({json.dumps(self.system_theme())})")

    def apply_theme(self, theme):
        dark = theme == "dark"
        Gtk.Settings.get_default().set_property("gtk-application-prefer-dark-theme", dark)
        rgba = Gdk.RGBA()
        rgba.parse("rgba(0,0,0,0)" if self.rounded else "#1e1e1e" if dark else "#ffffff")
        self.webview.set_background_color(rgba)
        self.theme = theme
        for listener in self.theme_listeners:
            listener(theme)

    # ------------------------------------------------------- window dragging

    def css_scale(self, page_width):
        """Screen pixels per page pixel. Not always 1: WebKit follows GNOME's text scaling (e.g. 1.04), so the
        page's coordinates must be converted before comparing them with GTK's."""
        alloc = self.webview.get_allocated_width()
        return alloc / page_width if page_width and alloc > 1 else 1.0

    def _in_drag_area(self, x, y):
        regions = self.drag_regions or {}
        scale = self.css_scale(regions.get("width"))
        x, y = x / scale, y / scale  # the regions are in page pixels

        def inside(r):
            return r[0] <= x < r[0] + r[2] and r[1] <= y < r[1] + r[3]
        return any(inside(r) for r in regions.get("areas", [])) and not any(
            inside(r) for r in regions.get("exclude", [])
        )

    def _on_button_press(self, _widget, event):
        if event.button != 1 or not self._in_drag_area(event.x, event.y):
            return False
        self.eval_js("window.N && N.ui && N.ui.closeTransient && N.ui.closeTransient()")
        if event.type == Gdk.EventType._2BUTTON_PRESS:
            self._press = None
            self.toggle_maximize()
            return True
        if event.type == Gdk.EventType.BUTTON_PRESS:
            self._press = (event.x, event.y)
            return True
        return True

    def _on_motion(self, _widget, event):
        if self._press is None:
            return False
        if not (event.state & Gdk.ModifierType.BUTTON1_MASK):
            self._press = None
            return False
        dx, dy = event.x - self._press[0], event.y - self._press[1]
        if dx * dx + dy * dy >= DRAG_THRESHOLD * DRAG_THRESHOLD:
            self._press = None
            self.begin_move_drag(1, int(event.x_root), int(event.y_root), event.time)
        return True

    def _on_button_release(self, _widget, event):
        if self._press is not None:
            self._press = None
            return True
        return False

    def toggle_maximize(self):
        if self.is_maximized():
            self.unmaximize()
        else:
            self.maximize()

    def toggle_fullscreen(self):
        if self.get_window() and self.get_window().get_state() & Gdk.WindowState.FULLSCREEN:
            self.unfullscreen()
        else:
            self.fullscreen()

    def _on_window_state(self, _widget, event):
        maximized = bool(event.new_window_state & (Gdk.WindowState.MAXIMIZED | Gdk.WindowState.FULLSCREEN))
        ctx = self.get_style_context()
        (ctx.add_class if maximized else ctx.remove_class)("maximized")
        self.eval_js(f"window.N && N.onWindowState && N.onWindowState({{maximized: {'true' if maximized else 'false'}}})")
        return False

    def _own_window_opens(self):
        self._own_window_open = True
        self._own_window_serial += 1  # a pending report from the last one is out of date

    def _run_dialog(self, run):
        """Run a system dialog (files, printing): one of Cahier's own windows, so not leaving the note."""
        self._own_window_opens()
        try:
            return run()
        finally:
            self._on_own_window_closed()

    def _on_own_window_closed(self, *_):
        # GTK hides the right-click menu before it runs the chosen item (a spelling suggestion), and the window is
        # active again only a moment later. Reporting now would tell the page the window was left: a
        # locked note would blur and lose its caret, and the suggestion would replace nothing.
        self._own_window_serial += 1
        GLib.timeout_add(300, self._after_own_window, self._own_window_serial)

    def _after_own_window(self, closes):
        if closes == self._own_window_serial:  # no other one opened meanwhile
            self._own_window_open = False
            self._on_active_changed()
        return False

    def _on_active_changed(self, *_):
        # The right-click menu, system dialogs and what is being dragged are windows of their own: meanwhile
        # the window only looks inactive.
        # Telling the page would blur an open locked note as if the user had left (privacy blur).
        if self._own_window_open:
            return
        self.eval_js(f"window.N && N.onWindowActive && N.onWindowActive({'true' if self.is_active() else 'false'})")

    # ----------------------------------------------------------- web policy

    def _on_decide_policy(self, _view, decision, kind):
        if kind in (WebKit2.PolicyDecisionType.NAVIGATION_ACTION, WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION):
            uri = decision.get_navigation_action().get_request().get_uri()
            # The app's page, and a plugin's sandboxed frame inside it (plugins.js).
            if (is_app_uri(uri) or is_plugin_frame_uri(uri)) and kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
                return False
            decision.ignore()
            if not uri.startswith("about:"):
                try:
                    Gtk.show_uri_on_window(self, uri, Gtk.get_current_event_time())
                except GLib.Error as exc:
                    print("Could not open", uri, exc, file=sys.stderr)
            return True
        return False

    def _on_context_menu(self, _view, menu, _event, hit):
        unwanted = {
            WebKit2.ContextMenuAction.COPY_IMAGE_TO_CLIPBOARD, WebKit2.ContextMenuAction.COPY_IMAGE_URL_TO_CLIPBOARD,
            WebKit2.ContextMenuAction.RELOAD, WebKit2.ContextMenuAction.GO_BACK,
            WebKit2.ContextMenuAction.GO_FORWARD, WebKit2.ContextMenuAction.STOP,
            WebKit2.ContextMenuAction.OPEN_LINK, WebKit2.ContextMenuAction.OPEN_LINK_IN_NEW_WINDOW,
            WebKit2.ContextMenuAction.DOWNLOAD_LINK_TO_DISK, WebKit2.ContextMenuAction.OPEN_IMAGE_IN_NEW_WINDOW,
            WebKit2.ContextMenuAction.DOWNLOAD_IMAGE_TO_DISK, WebKit2.ContextMenuAction.OPEN_FRAME_IN_NEW_WINDOW,
            WebKit2.ContextMenuAction.OPEN_VIDEO_IN_NEW_WINDOW, WebKit2.ContextMenuAction.OPEN_AUDIO_IN_NEW_WINDOW,
        }
        if not DEBUG:
            unwanted.add(WebKit2.ContextMenuAction.INSPECT_ELEMENT)
        for item in list(menu.get_items()):
            if item.get_stock_action() in unwanted:
                menu.remove(item)
        # Drop leading/trailing/duplicate separators left behind.
        items = menu.get_items()
        prev_sep = True
        for item in list(items):
            sep = item.is_separator()
            if sep and prev_sep:
                menu.remove(item)
            prev_sep = sep
        items = menu.get_items()
        if items and items[-1].is_separator():
            menu.remove(items[-1])
        # Right-clicking a photo: Copy copies the photo itself (WebKit's would copy the text selection).
        # Cut is left out: the photo would be gone before it is pasted. Copy, then Delete, does that.
        uri = hit.get_image_uri() if hit.context_is_image() else None
        if uri:
            self._photo_copy_item(menu, uri)
        if menu.get_n_items() == 0:
            return True  # nothing to show
        self._own_window_opens()
        return False

    def _photo_copy_item(self, menu, uri):
        action = Gio.SimpleAction.new("copy-image", None)
        action.connect("activate", lambda *_a: self.api.copyImage(uri))
        copy = WebKit2.ContextMenuItem.new_from_gaction(action, "_Copy", None)
        stock = (WebKit2.ContextMenuAction.CUT, WebKit2.ContextMenuAction.COPY)
        items = menu.get_items()
        at = next((i for i, it in enumerate(items) if it.get_stock_action() in stock), None)
        for it in items:
            if it.get_stock_action() in stock:
                menu.remove(it)
        if at is None:
            at = 0
            rest = menu.get_items()
            if rest and not rest[0].is_separator():
                menu.prepend(WebKit2.ContextMenuItem.new_separator())
        menu.insert(copy, at)

    def _on_load_changed(self, _view, event):
        if event != WebKit2.LoadEvent.FINISHED:
            return
        test = env("TEST")
        if test:
            # Page tests (tests/page/run.py): the harness and what matrix tests share, then the test file, then run them.
            here = os.path.join(PACKAGE_DIR, "..", "..", "tests", "page")
            script = ""
            for path in (os.path.join(here, "harness.js"), os.path.join(here, "matrix.js"), test):
                with open(path, encoding="utf-8") as fh:
                    script += fh.read() + "\n"
            script += "window.__runTests();"
            GLib.timeout_add(300, lambda: (self.eval_js(script), False)[1])
            return
        snapshot = env("SNAPSHOT")
        if snapshot:
            script = env("EVAL")
            if script:
                GLib.timeout_add(1200, lambda: (self.eval_js(script), False)[1])
            GLib.timeout_add(int(env("SNAPSHOT_DELAY", "2500")), self._take_snapshot, snapshot)

    # --------------------------------------------- reloading behind a picture

    def reload_behind_picture(self):
        """Reload the page behind a still picture of the window, so it doesn't flicker; the page lets go of
        the picture once it is drawn again (release_picture)."""
        def done(view, res):
            try:
                surface = view.get_snapshot_finish(res)
            except GLib.Error as exc:  # without a picture the reload still happens, only less smoothly
                print("window picture failed:", exc, file=sys.stderr)
                self.webview.reload()
                return
            scale = self.get_scale_factor()
            surface.set_device_scale(scale, scale)
            self.release_picture(fade=False)
            picture = Gtk.Image.new_from_surface(surface)
            picture.set_halign(Gtk.Align.START)
            picture.set_valign(Gtk.Align.START)
            self.overlay.add_overlay(picture)
            picture.show()
            self._picture = picture
            # If the page never says it's back (it failed to start), the picture must not hide that.
            GLib.timeout_add_seconds(10, self._picture_overdue, picture)
            self.webview.reload()

        self.webview.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)

    def _picture_overdue(self, picture):
        if self._picture is picture:
            print("the page did not come back after reloading; removing the window picture", file=sys.stderr)
            self.release_picture()
        return False

    def release_picture(self, fade=True):
        picture, self._picture = self._picture, None
        if picture is None:
            return
        if not fade:
            picture.destroy()
            return
        steps = [0.75, 0.5, 0.25, 0.0]  # a short fade, about 70 ms

        def step():
            if not steps:
                picture.destroy()
                return False
            picture.set_opacity(steps.pop(0))
            return True
        GLib.timeout_add(16, step)

    def _take_snapshot(self, path):
        def done(view, res):
            try:
                view.get_snapshot_finish(res).write_to_png(path)
                print("snapshot written to", path)
            except GLib.Error as exc:
                print("snapshot failed:", exc, file=sys.stderr)
            self.finish_close()

        self.webview.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)
        return False

    # -------------------------------------------------------------- dialogs

    def choose_save_path(self, title, name):
        dialog = Gtk.FileChooserNative.new(title, self, Gtk.FileChooserAction.SAVE, "_Save", "_Cancel")
        dialog.set_current_name(name)
        dialog.set_do_overwrite_confirmation(True)
        return self._run_in_documents(dialog)

    def choose_folder(self, title, accept="_Export"):
        dialog = Gtk.FileChooserNative.new(title, self, Gtk.FileChooserAction.SELECT_FOLDER, accept, "_Cancel")
        return self._run_in_documents(dialog)

    def _run_in_documents(self, dialog):
        """Show a file dialog opened in the Documents folder; the chosen path, or None."""
        docs = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS)
        if docs:
            dialog.set_current_folder(docs)
        path = dialog.get_filename() if self._run_dialog(dialog.run) == Gtk.ResponseType.ACCEPT else None
        dialog.destroy()
        return path

    def choose_open_paths(self, title, accept="_Import", kind="text"):
        dialog = Gtk.FileChooserNative.new(title, self, Gtk.FileChooserAction.OPEN, accept, "_Cancel")
        dialog.set_select_multiple(True)
        flt = Gtk.FileFilter()
        if kind == "text":
            flt.set_name("Text, Markdown and HTML")
            for pattern in ("*.txt", "*.md", "*.markdown", "*.html", "*.htm", "*.TXT", "*.MD", "*.HTML"):
                flt.add_pattern(pattern)
        elif kind == "plugin":
            flt.set_name("Plugins (.zip)")
            flt.add_pattern("*.zip")
        elif kind == "image":
            flt.set_name("Images")
            flt.add_mime_type("image/*")
        if kind:
            dialog.add_filter(flt)
        paths = dialog.get_filenames() if self._run_dialog(dialog.run) == Gtk.ResponseType.ACCEPT else []
        dialog.destroy()
        return paths

    def print_page(self, pdf_path=None):
        """Print the open note (Ctrl+P), or write it straight to a PDF file. The page's print style lays the
        note out on A4 in the light look; the margins come from here."""
        setup = Gtk.PageSetup()
        setup.set_paper_size(Gtk.PaperSize.new(Gtk.PAPER_NAME_A4))
        for side in ("top", "bottom", "left", "right"):
            getattr(setup, f"set_{side}_margin")(20, Gtk.Unit.MM)
        op = WebKit2.PrintOperation.new(self.webview)
        op.set_page_setup(setup)
        if not pdf_path:
            self._run_dialog(lambda: op.run_dialog(self))
            return
        settings = Gtk.PrintSettings()
        settings.set_printer("Print to File")
        settings.set(Gtk.PRINT_SETTINGS_OUTPUT_FILE_FORMAT, "pdf")
        settings.set(Gtk.PRINT_SETTINGS_OUTPUT_URI, GLib.filename_to_uri(pdf_path))
        op.set_print_settings(settings)
        op.connect("finished", lambda *_: self.eval_js("N.ui && N.ui.toast('Exported as PDF')"))
        op.connect("failed", lambda _op, err: self.eval_js(f"N.ui && N.ui.alert('Couldn’t export the PDF', {json.dumps(err.message)})"))
        op.print_()

    # --------------------------------------------------------------- close

    def _on_delete(self, *_):
        if self._closing:
            return False
        if self.store.get_setting("background") and not self._quitting:
            # Background mode: only hide, so iCloud Notes stays loaded and the app opens instantly.
            self.eval_js("N.beforeHide && N.beforeHide()")
            self._save_geometry()
            self.hide()
            return True
        self._closing = True
        self.eval_js("N.beforeQuit ? N.beforeQuit() : window.webkit.messageHandlers.bridge.postMessage("
                     "JSON.stringify({id: null, method: 'quitReady', args: []}))")
        # Fallback for a page that never answers; the page cancels it when it asks about unsaved edits.
        self._close_timer = GLib.timeout_add(2500, self.finish_close)
        return True

    def hold_close(self):
        if self._close_timer:
            GLib.source_remove(self._close_timer)
            self._close_timer = 0
        self._closing = self._quitting = False

    def quit_app(self):
        """Really quit, also in background mode (Ctrl+Q, Quit Cahier). The open note is saved first."""
        self._quitting = True
        self.close()

    def _save_geometry(self):
        maximized = self.is_maximized()
        self.store.set_setting("window.maximized", maximized)
        if not maximized:
            w, h = self.get_size()
            self.store.set_setting("window.width", w)
            self.store.set_setting("window.height", h)

    def finish_close(self):
        if self._closed:
            return False
        self._closed = True
        self._close_timer = 0
        for listener in self.close_listeners:
            listener()
        self._save_geometry()
        self.destroy()
        return False

