"""iCloud Notes on the web, laid over part of the window (the iCloud place)."""

import json
import os
import time
import traceback

from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2

from .paths import runtime_path


class ICloudViewMixin:
    # ------------------------------------------------- iCloud on the web

    # The iCloud view starts loading as soon as the window opens, and only appears once iCloud Notes has
    # drawn the notes: until then the page shows its own calm "Loading" screen instead of a page being
    # built up piece by piece.
    # Ready: the notes app frame has drawn its notes (not just its frame with Apple's own "Loading…") and
    # stopped changing. Another page (Apple's sign-in, an error) is shown a few seconds after it loaded.
    ICLOUD_READY_JS = """(() => { const f = document.querySelector('iframe');
      if (!f) return '';
      const d = f.contentDocument; const t = (d && d.body && d.body.innerText || '').trim();
      if (!d || d.readyState !== 'complete' || t.length < 150 || /Loading/.test(t)) return '';
      return 'notes:' + d.getElementsByTagName('*').length + ':' + t.length; })()"""

    def _icloud_view(self, url=None):
        from .icloud import USER_AGENT
        if self.icloud_view is not None:
            if url:
                self.icloud_view.load_uri(url)
            return self.icloud_view
        view = WebKit2.WebView.new_with_context(self.api._icloud().session.context)
        view.get_settings().set_user_agent(USER_AGENT)
        # Pop-ups (Apple's sign-in, share sheets) stay in this view.
        view.connect("create", lambda v, action: (v.load_request(action.get_request()), None)[1])
        view.connect("load-changed", self._on_icloud_load)
        view.connect("load-failed", self._on_icloud_load_failed)
        view.set_halign(Gtk.Align.FILL)
        view.set_valign(Gtk.Align.FILL)
        view.set_no_show_all(True)
        self._paint_icloud_view(view)
        self.overlay.add_overlay(view)
        self.icloud_view = view
        self.icloud_ready = False
        self.icloud_wanted = False
        self._icloud_last, self._icloud_settle = "", 0
        view.load_uri(url or "https://www.icloud.com/notes/")
        GLib.timeout_add(150, self._poll_icloud_ready)
        return view

    def _paint_icloud_view(self, view):
        rgba = Gdk.RGBA()
        rgba.parse("#1e1e1e" if self.theme == "dark" else "#ffffff")
        view.set_background_color(rgba)  # no white flash in dark mode

    def _on_icloud_load(self, _view, event):
        if event == WebKit2.LoadEvent.FINISHED and not self.icloud_ready:
            # Never keep it hidden for long, whatever the page does.
            GLib.timeout_add_seconds(9, lambda: (self._icloud_is_ready(), False)[1])

    def _on_icloud_load_failed(self, _view, _event, uri, error):
        """No network yet (the app started at login before Wi-Fi was up) or it dropped: load the page again as
        soon as the network is back, and every few seconds in case that is never reported."""
        if error.matches(WebKit2.NetworkError.quark(), WebKit2.NetworkError.CANCELLED) or \
                error.matches(WebKit2.PolicyError.quark(), WebKit2.PolicyError.FRAME_LOAD_INTERRUPTED_BY_POLICY_CHANGE):
            return False  # replaced by another load, not a failure
        self._icloud_failed_uri = uri
        if not getattr(self, "_icloud_retry_hooked", False):
            self._icloud_retry_hooked = True
            Gio.NetworkMonitor.get_default().connect(
                "network-changed", lambda _m, available: available and self._retry_icloud())
        if not getattr(self, "_icloud_retry_timer", 0):
            self._icloud_retry_timer = GLib.timeout_add_seconds(5, self._on_icloud_retry_timer)
        return False  # WebKit shows its error page meanwhile

    def _on_icloud_retry_timer(self):
        self._icloud_retry_timer = 0
        return self._retry_icloud()

    def _retry_icloud(self):
        uri, self._icloud_failed_uri = getattr(self, "_icloud_failed_uri", None), None
        if getattr(self, "_icloud_retry_timer", 0):
            GLib.source_remove(self._icloud_retry_timer)
            self._icloud_retry_timer = 0
        if uri and self.icloud_view is not None:
            self.icloud_view.load_uri(uri)
        return False

    def _poll_icloud_ready(self):
        if self.icloud_ready or self.icloud_view is None:
            return False

        def got(view, res):
            try:
                state = view.evaluate_javascript_finish(res).to_string()
            except GLib.Error:
                return
            if state:
                if not self.store.get_setting("icloud.configured"):
                    self.store.set_setting("icloud.configured", True)  # signed in: the app opens on iCloud from now on
                # The notes are there; wait until iCloud stops building the page (list, note, tables): its
                # requests never settle (it keeps polling for changes), so look at what is drawn.
                self._icloud_settle = self._icloud_settle + 1 if state == self._icloud_last else 0
                self._icloud_last = state
                if self._icloud_settle >= 10:
                    self._icloud_is_ready()

        self.icloud_view.evaluate_javascript(self.ICLOUD_READY_JS, -1, None, None, None, got)
        return True

    def _icloud_is_ready(self):
        if self.icloud_ready or self.icloud_view is None:
            return
        self.icloud_ready = True
        self.icloud_view.set_opacity(1)

    def icloud_configured(self):
        """Whether iCloud has been set up: its notes were shown once, or a signed-in session is already saved.
        Until then the app opens on Local."""
        if self.store.get_setting("icloud.configured"):
            return True
        try:
            with open(os.path.join(self.store.data_dir, "icloud-web", "session.json"), encoding="utf-8") as fh:
                return "X-APPLE-WEBAUTH-TOKEN" in json.load(fh)
        except (OSError, ValueError, TypeError):
            return False

    def preload_icloud_web(self):
        """Start loading iCloud Notes on the web while the app itself starts: when it opens on iCloud, or to
        have it ready in background mode."""
        if self.store.get_setting("icloudEnabled", True) is False:
            return False
        if self.icloud_configured() and (self.store.get_setting("lastMode") != "local" or self.store.get_setting("background")):
            self._icloud_view()
        return False

    def show_icloud_web(self, box, url=None):
        """Lay iCloud Notes on the web over the page area in `box` (CSS pixels from each window edge)."""
        view = self._icloud_view(url)
        scale = self._css_scale = self.css_scale(box.get("pageWidth"))  # box is in page pixels
        view.set_margin_start(max(0, round(box.get("left", 0) * scale)))
        view.set_margin_top(max(0, round(box.get("top", 0) * scale)))
        view.set_margin_end(max(0, round(box.get("right", 0) * scale)))
        view.set_margin_bottom(max(0, round(box.get("bottom", 0) * scale)))
        self.icloud_wanted = True
        # While loading it is shown fully transparent: iCloud only draws some parts (tables, images) on a
        # visible page, and it appears all at once when done.
        view.set_opacity(1 if self.icloud_ready else 0)
        view.show()

    def _frozen_path(self):
        # In the user's runtime folder: in memory, private to the user, gone at logout.
        return runtime_path("icloud-freeze.png")  # served to the page as cahier://runtime/icloud-freeze.png

    def freeze_icloud_web(self):
        """A sheet or menu of the page opens over iCloud: put a picture of iCloud in its place first, so it stays
        in view (dimmed) instead of leaving an empty grey area while the live view steps aside."""
        view = self.icloud_view
        if view is None or not view.get_visible() or not self.icloud_ready:
            self.eval_js("N.app.icloudFrozen(null)")  # nothing to picture: the page just hides it
            return
        path = self._frozen_path()

        def done(v, res):
            try:
                surface = v.get_snapshot_finish(res)
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "wb") as fh:
                    surface.write_to_png(fh)
                # The page shows the picture exactly where the live view is, then asks to hide it (hideICloudWeb).
                a = v.get_allocation()
                x, y = v.translate_coordinates(self.webview, 0, 0) or (a.x, a.y)
                s = getattr(self, "_css_scale", 1.0)  # screen pixels to page pixels
                rect = {"left": x / s, "top": y / s, "width": a.width / s, "height": a.height / s}
                uri = f"cahier://runtime/icloud-freeze.png?t={time.time()}"  # a new picture each time, not a cached one
                self.eval_js(f"N.app.icloudFrozen({json.dumps(uri)}, {json.dumps(rect)})")
            except Exception:  # never leave the page waiting: then it just hides the live view
                traceback.print_exc()
                self.eval_js("N.app.icloudFrozen(null)")

        view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)

    def forget_frozen_icloud(self):
        try:
            os.remove(self._frozen_path())
        except OSError:
            pass

    def hide_icloud_web(self):
        """Returns whether it was showing."""
        if self.icloud_view is None:
            return False
        was = self.icloud_wanted
        self.icloud_wanted = False
        self.icloud_view.hide()
        return was

