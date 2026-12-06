"""iCloud Notes on the web inside Cahier's window.

The view uses a browser profile of its own (<data>/icloud-web), so the Apple session never mixes with the
app's page. Apple's sign-in cookies are session cookies, which WebKit drops when the app quits; giving them
an expiry date keeps you signed in. Your password goes to Apple's page only.
"""

import contextlib
import json
import os
import re
import time
import traceback

from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2

from cahier.paths import runtime_path

NOTES_URL = "https://www.icloud.com/notes/"
# iCloud.com only serves its full Notes app to the browsers it knows.
USER_AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
              "(KHTML, like Gecko) Version/17.5 Safari/605.1.15")
APPLE_DOMAIN = re.compile(r"(^|\.)(icloud|apple)\.com$")
SESSION_KEEP_DAYS = 60  # how long Apple's session cookies are kept; Apple still decides when a session ends
FROZEN = "icloud-freeze.png"
# Ready: the notes frame has drawn its notes (not only Apple's own "Loading…") and stopped changing.
READY_JS = """(() => { const f = document.querySelector('iframe');
  if (!f) return '';
  const d = f.contentDocument; const t = (d && d.body && d.body.innerText || '').trim();
  if (!d || d.readyState !== 'complete' || t.length < 150 || /Loading/.test(t)) return '';
  return 'notes:' + d.getElementsByTagName('*').length + ':' + t.length; })()"""


class WebSession:
    """The persistent browser profile for iCloud.com."""

    def __init__(self, data_dir):
        self.base = os.path.join(data_dir, "icloud-web")
        os.makedirs(self.base, exist_ok=True)
        os.chmod(self.base, 0o700)  # the session cookies grant access to the iCloud account
        self.manager = WebKit2.WebsiteDataManager(base_data_directory=os.path.join(self.base, "data"),
                                                  base_cache_directory=os.path.join(self.base, "cache"))
        self.context = WebKit2.WebContext.new_with_website_data_manager(self.manager)
        cookies = self.manager.get_cookie_manager()
        cookies.set_persistent_storage(os.path.join(self.base, "cookies.sqlite"), WebKit2.CookiePersistentStorage.SQLITE)
        cookies.set_accept_policy(WebKit2.CookieAcceptPolicy.ALWAYS)
        if os.path.exists(os.path.join(self.base, "cookies.sqlite")):
            os.chmod(os.path.join(self.base, "cookies.sqlite"), 0o600)
        self._keeping = False
        cookies.connect("changed", self._on_cookies_changed)

    def _on_cookies_changed(self, manager):
        if not self._keeping:
            self._keeping = True
            manager.get_all_cookies(None, self._keep_session_cookies)

    def _keep_session_cookies(self, manager, result):
        self._keeping = False
        try:
            cookies = manager.get_all_cookies_finish(result) or []
        except GLib.Error as exc:  # nothing to keep this time; the next change tries again
            print(f"iCloud: could not read cookies: {exc.message}")
            return
        expires = GLib.DateTime.new_now_utc().add_days(SESSION_KEEP_DAYS)
        for cookie in cookies:
            if cookie.get_expires() is None and APPLE_DOMAIN.search(cookie.get_domain() or ""):
                cookie.set_expires(expires)
                manager.add_cookie(cookie, None, None)  # replaces the session cookie of the same name

    def sign_out(self, done):
        def cleared(manager, result):
            manager.clear_finish(result)
            done()

        self.manager.clear(WebKit2.WebsiteDataTypes.ALL, 0, None, cleared)


class ICloudPlace:
    """The view of the iCloud place, over the part of the window the page reserves for it."""

    def __init__(self, host):
        self.host = host
        self.win = host.window
        self.store = host.store
        self.session = WebSession(self.store.data_dir)
        self.view = None
        self.ready = False      # iCloud has drawn the notes: the view can be seen
        self.wanted = False     # the page shows the iCloud place
        self.scale = 1.0        # screen pixels per page pixel, from the last show()
        self._last, self._settle = "", 0
        self._failed_uri = None
        self._retry_timer = 0
        self._watching_network = False
        self.win.schemes.runtime_files.add(FROZEN)
        self.win.theme_listeners.append(self._paint)
        self.win.close_listeners.append(self.forgetFrozen)
        GLib.idle_add(self._preload)

    # ----------------------------------------------------------------- page

    def state(self):
        """For the page: whether iCloud has been set up (then the app may open on it)."""
        return {"configured": bool(self.store.get_setting("icloud.configured"))}

    def show(self, box, url=None):
        """Lay iCloud over the page area in box (page pixels from each window edge). Until iCloud has
        drawn its notes the view is fully transparent: it only draws some parts on a visible page, and
        appears all at once when done."""
        view = self._view(url)
        self.scale = self.win.css_scale(box.get("pageWidth"))
        view.set_margin_start(max(0, round(box.get("left", 0) * self.scale)))
        view.set_margin_top(max(0, round(box.get("top", 0) * self.scale)))
        view.set_margin_end(max(0, round(box.get("right", 0) * self.scale)))
        view.set_margin_bottom(max(0, round(box.get("bottom", 0) * self.scale)))
        self.wanted = True
        view.set_opacity(1 if self.ready else 0)
        view.show()

    def hide(self):
        """Returns whether it was showing."""
        was, self.wanted = self.wanted, False
        if self.view is not None:
            self.view.hide()
        return was

    def freeze(self):
        """A menu or dialog of the page opens over iCloud: hand the page a picture of iCloud to show in its
        place, so it stays in view (dimmed) instead of an empty area while the live view steps aside."""
        view = self.view
        if view is None or not view.get_visible() or not self.ready:
            self._tell_page_frozen(None)
            return

        def done(v, result):
            try:
                surface = v.get_snapshot_finish(result)
                fd = os.open(runtime_path(FROZEN), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "wb") as fh:
                    surface.write_to_png(fh)
                a = v.get_allocation()
                x, y = v.translate_coordinates(self.win.webview, 0, 0) or (a.x, a.y)
                s = self.scale
                self._tell_page_frozen(f"cahier://runtime/{FROZEN}?t={time.time()}",
                                       {"left": x / s, "top": y / s, "width": a.width / s, "height": a.height / s})
            except Exception:  # boundary: the page must never wait for a picture; without one it just hides iCloud
                traceback.print_exc()
                self._tell_page_frozen(None)

        view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)

    def forgetFrozen(self):
        with contextlib.suppress(FileNotFoundError):  # no picture was taken: nothing to remove
            os.remove(runtime_path(FROZEN))

    def signOut(self):
        """Forget the Apple session; the iCloud place shows Apple's sign-in again."""
        def done():
            self.store.set_setting("icloud.configured", False)
            if self.view is not None:
                self.ready = False
                self.view.load_uri(NOTES_URL)
        self.session.sign_out(done)

    def close(self):
        self.hide()
        for listeners, fn in ((self.win.theme_listeners, self._paint), (self.win.close_listeners, self.forgetFrozen)):
            if fn in listeners:
                listeners.remove(fn)
        if self.view is not None:
            self.view.destroy()
            self.view = None

    def _tell_page_frozen(self, uri, rect=None):
        self.win.eval_js(f"window.N && N.icloud && N.icloud.frozen({json.dumps(uri)}, {json.dumps(rect)})")

    # ----------------------------------------------------------------- view

    def _preload(self):
        """Start loading while the app starts, when it will open on iCloud or runs in the background, so it is
        there at once."""
        if self.state()["configured"] and (self.store.get_setting("lastMode") == "icloud" or self.store.get_setting("background")):
            self._view()
        return False

    def _view(self, url=None):
        if self.view is not None:
            if url:
                self.view.load_uri(url)
            return self.view
        view = WebKit2.WebView.new_with_context(self.session.context)
        view.get_settings().set_user_agent(USER_AGENT)
        view.connect("create", lambda v, action: (v.load_request(action.get_request()), None)[1])  # pop-ups stay here
        view.connect("load-changed", self._on_load)
        view.connect("load-failed", self._on_load_failed)
        view.set_halign(Gtk.Align.FILL)
        view.set_valign(Gtk.Align.FILL)
        view.set_no_show_all(True)
        self.view = view
        self._paint(self.win.theme)
        self.win.overlay.add_overlay(view)
        self.ready = False
        self._last, self._settle = "", 0
        view.load_uri(url or NOTES_URL)
        GLib.timeout_add(150, self._poll_ready)
        return view

    def _paint(self, theme):
        if self.view is not None:
            rgba = Gdk.RGBA()
            rgba.parse("#1e1e1e" if theme == "dark" else "#ffffff")
            self.view.set_background_color(rgba)  # no white flash in dark mode

    def _on_load(self, _view, event):
        if event == WebKit2.LoadEvent.FINISHED and not self.ready:
            GLib.timeout_add_seconds(9, lambda: (self._is_ready(), False)[1])  # never hidden for long

    def _on_load_failed(self, _view, _event, uri, error):
        """No network yet (started at login before Wi-Fi) or it dropped: load again as soon as the network is
        back, and every few seconds in case that is never reported."""
        if error.matches(WebKit2.NetworkError.quark(), WebKit2.NetworkError.CANCELLED) or \
                error.matches(WebKit2.PolicyError.quark(), WebKit2.PolicyError.FRAME_LOAD_INTERRUPTED_BY_POLICY_CHANGE):
            return False  # replaced by another load, not a failure
        self._failed_uri = uri
        if not self._watching_network:
            self._watching_network = True
            Gio.NetworkMonitor.get_default().connect("network-changed", lambda _m, available: available and self._retry())
        if not self._retry_timer:
            self._retry_timer = GLib.timeout_add_seconds(5, self._retry)
        return False  # WebKit shows its error page meanwhile

    def _retry(self):
        uri, self._failed_uri = self._failed_uri, None
        if self._retry_timer:
            GLib.source_remove(self._retry_timer)
            self._retry_timer = 0
        if uri and self.view is not None:
            self.view.load_uri(uri)
        return False

    def _poll_ready(self):
        if self.ready or self.view is None:
            return False

        def got(view, result):
            try:
                state = view.evaluate_javascript_finish(result).to_string()
            except GLib.Error:  # the page was replaced meanwhile; the next poll asks again
                return
            if state:
                if not self.store.get_setting("icloud.configured"):
                    self.store.set_setting("icloud.configured", True)  # signed in: the app may open on iCloud now
                # iCloud keeps polling for changes, so its requests never settle: wait until the drawing does.
                self._settle = self._settle + 1 if state == self._last else 0
                self._last = state
                if self._settle >= 10:
                    self._is_ready()

        self.view.evaluate_javascript(READY_JS, -1, None, None, None, got)
        return True

    def _is_ready(self):
        if self.ready or self.view is None:
            return
        self.ready = True
        self.view.set_opacity(1)
