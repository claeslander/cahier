"""The URI schemes the window serves itself, so the page needs no access to the file system.

    cahier://app/<path>                     the app's own page: index.html, scripts, styles, fonts
    cahier://app/__icon/<name>-symbolic     an icon of the desktop's icon theme (look.py)
    cahier://runtime/<name>                 files written at run time, by name (Schemes.runtime_files)
    notes-file://attachment/<name>          a plain attachment (attachments.py)
    notes-locked://attachment/<name>        an encrypted attachment, decrypted in memory

The page is loaded from cahier://app/ with file access turned off; the Content-Security-Policy in
index.html limits what it can load to these schemes.
"""

import mimetypes
import os
import posixpath
import urllib.parse

from gi.repository import Gio, GLib

from .attachments import FILE_SCHEME, LOCKED_SCHEME, file_path
from .paths import WEB_DIR, runtime_path

APP_SCHEME = "cahier"
APP_URI = APP_SCHEME + "://app/"

MIME = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html",
        ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff",
        ".ttf": "font/ttf", ".png": "image/png"}


def mime_type(name):
    return MIME.get(os.path.splitext(name)[1].lower()) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def resolve_in(root, rel):
    """root/rel if it stays inside root (no .., no absolute paths, no symlink out), else None."""
    rel = posixpath.normpath("/" + urllib.parse.unquote(rel or "")).lstrip("/")
    if not rel or rel == ".":
        rel = "index.html"
    path = os.path.realpath(os.path.join(root, *rel.split("/")))
    root = os.path.realpath(root)
    if path != root and not path.startswith(root + os.sep):
        return None
    return path if os.path.isfile(path) else None


def _finish_bytes(request, data, mime):
    request.finish(Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(data)), len(data), mime)


def _fail(request, message):
    request.finish_error(GLib.Error(message))


class Schemes:
    """Registers the schemes on a WebContext. `api` reads attachments; `extra` maps an app host
    (such as "plugin") to a function(path) -> (bytes, mime) or None, for the plugin host."""

    def __init__(self, context, api):
        self.api = api
        self.extra = {}
        self.index_hook = None  # changes index.html as it is served (the window adds plugins' page code)
        self.runtime_files = set()  # names in runtime_path() the page may load, such as a plugin's picture
        security = context.get_security_manager()
        for scheme, handler in ((APP_SCHEME, self._on_app), (FILE_SCHEME, self._on_file),
                                (LOCKED_SCHEME, self._on_locked)):
            context.register_uri_scheme(scheme, handler)
            security.register_uri_scheme_as_secure(scheme)
            security.register_uri_scheme_as_cors_enabled(scheme)

    def _on_app(self, request):
        parsed = urllib.parse.urlsplit(request.get_uri())
        host, path = parsed.netloc, parsed.path
        try:
            if host == "app" and path.startswith("/__icon/") and "icon" in self.extra:
                # On the page's own origin: CSS masks are fetched with CORS, and another origin would fail.
                found = self.extra["icon"](path[len("/__icon"):])
                if found is None:
                    return _fail(request, f"No icon {path}")
                return _finish_bytes(request, found[0], found[1])
            if host == "app":
                found = resolve_in(WEB_DIR, path)
                if found is None:
                    return _fail(request, f"Not found: {path}")
                with open(found, "rb") as fh:
                    data = fh.read()
                if self.index_hook and os.path.basename(found) == "index.html":
                    data = self.index_hook(data.decode("utf-8")).encode("utf-8")
                return _finish_bytes(request, data, mime_type(found))
            if host == "runtime":
                name = posixpath.basename(path)
                if name not in self.runtime_files:
                    return _fail(request, f"Not found: {path}")
                with open(runtime_path(name), "rb") as fh:
                    return _finish_bytes(request, fh.read(), mime_type(name))
            if host in self.extra:
                found = self.extra[host](path)
                if found is None:
                    return _fail(request, f"Not found: {path}")
                return _finish_bytes(request, found[0], found[1])
        except OSError as exc:
            return _fail(request, str(exc))
        return _fail(request, f"Unknown address {request.get_uri()}")

    def _on_file(self, request):
        path = file_path(request.get_uri(), self.api.store.attachments_dir)
        if path is None:
            return _fail(request, "No such attachment")
        try:
            with open(path, "rb") as fh:
                data = fh.read()
        except OSError as exc:
            return _fail(request, str(exc))
        _finish_bytes(request, data, mime_type(self.api._plain_name(os.path.basename(path))))

    def _on_locked(self, request):
        try:
            data = self.api.read_locked(request.get_uri())
        except (OSError, ValueError, PermissionError) as exc:
            return _fail(request, str(exc))
        _finish_bytes(request, data, mime_type(self.api._plain_name(request.get_path())))


def is_app_uri(uri):
    return uri.startswith(APP_URI)


def is_plugin_frame_uri(uri):
    """cahier://plugin/<id>/__frame.html: the page a web plugin runs in."""
    parts = urllib.parse.urlsplit(uri)
    return parts.scheme == APP_SCHEME and parts.netloc == "plugin" and parts.path.endswith("/__frame.html") \
        and parts.path.count("/") == 2 and not parts.query

