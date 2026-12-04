"""Finds plugins, keeps track of which are on, and gives them the services that need Python.

Where plugins come from, the first one found winning for an id:

    developer folders     Settings → Plugins → Load Plugin from Folder… (for people writing one)
    <data>/plugins/<id>   installed by the user: from a file now, from the marketplace later
    <app>/plugins/<id>    first-party plugins in a source checkout
    $XDG_DATA_DIRS/cahier/plugins/<id>   from distribution packages (/usr/share/cahier/plugins)

Web plugins run in the page, sandboxed (plugins.js); this class only serves their files and the
services the page asks for on their behalf, re-checking the plugin's permissions. Native plugins
(Python) run here, with full access: they are loaded only from distribution packages and developer
folders, or once the user has trusted that exact version (its files' hash) in Settings.
"""

import base64
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import time
import traceback
import types
import urllib.error
import urllib.parse
import urllib.request
import zipfile

from gi.repository import GLib

from .. import SLUG, __version__
from ..paths import PACKAGE_DIR
from .manifest import ManifestError, describe_permission, load as load_manifest

FETCH_MAX = 5 * 1024 * 1024
PICK_MAX = 20 * 1024 * 1024
ARCHIVE_MAX = 50 * 1024 * 1024
ARCHIVE_FILES = 2000
FRAME_RUNTIME = "plugin-runtime.js"


def system_plugin_dirs():
    dirs = [os.path.join(d, SLUG, "plugins") for d in GLib.get_system_data_dirs()]
    source = os.path.normpath(os.path.join(PACKAGE_DIR, "..", "..", "plugins"))  # a source checkout
    return [source] + dirs


def tree_hash(folder):
    """SHA-256 over every file's path and contents: what the user trusted, for a native plugin."""
    h = hashlib.sha256()
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if d != "__pycache__")
        for name in sorted(files):
            path = os.path.join(root, name)
            h.update(os.path.relpath(path, folder).encode() + b"\0")
            with open(path, "rb") as fh:
                h.update(hashlib.sha256(fh.read()).digest())
    return h.hexdigest()


def host_allowed(host, permissions):
    host = (host or "").lower().rstrip(".")
    for p in permissions:
        if not p.startswith("network:"):
            continue
        allowed = p[len("network:"):]
        if allowed.startswith("*."):
            if host.endswith(allowed[1:]):
                return True
        elif host == allowed:
            return True
    return False


# The stand-in module of a native plugin that has only page code.
PAGE_ONLY = types.SimpleNamespace()

class Plugin:
    def __init__(self, folder, origin, manifest=None, error=None):
        self.folder = folder
        self.origin = origin  # "developer", "user", "builtin" or "system"
        self.manifest = manifest
        self.error = error
        self.id = manifest["id"] if manifest else os.path.basename(folder)
        self.native = None  # the activated module of a native plugin
        self.native_error = None

    @property
    def runtime(self):
        return self.manifest["runtime"] if self.manifest else None

    def has(self, permission):
        return bool(self.manifest) and permission in self.manifest["permissions"]


class PluginHost:
    def __init__(self, store, bridge=None, window=None):
        self.store = store
        self.bridge = bridge
        self.win = window
        self.plugins = {}  # id -> Plugin
        self.shadowed = []  # Plugins hidden by one with the same id found earlier
        self.test_pick = None  # page tests: the folder the file and folder pickers answer with
        self.discover()

    # ------------------------------------------------------------ discovery

    @property
    def user_dir(self):
        return os.path.join(self.store.data_dir, "plugins")

    def search_path(self):
        dev = [(p, "developer") for p in self.store.get_setting("plugins.devFolders", []) or []]
        return dev + [(self.user_dir, "user")] + [(d, "system") for d in system_plugin_dirs()]

    def discover(self):
        self.plugins, self.shadowed = {}, []
        for path, origin in self.search_path():
            folders = [path] if origin == "developer" else self._children(path)
            for folder in folders:
                o = "builtin" if origin == "system" and folder.startswith(system_plugin_dirs()[0]) else origin
                try:
                    plugin = Plugin(folder, o, load_manifest(folder))
                except ManifestError as exc:
                    plugin = Plugin(folder, o, error=str(exc))
                if plugin.id in self.plugins:
                    self.shadowed.append(plugin)
                else:
                    self.plugins[plugin.id] = plugin
        return self.plugins

    @staticmethod
    def _children(path):
        try:
            return [os.path.join(path, n) for n in sorted(os.listdir(path))
                    if os.path.isfile(os.path.join(path, n, "plugin.json"))]
        except OSError:
            return []

    # ------------------------------------------------------------ on and off

    def _enabled_map(self):
        return self.store.get_setting("plugins.enabled", {}) or {}

    def is_enabled(self, plugin):
        if plugin.manifest is None:
            return False
        choice = self._enabled_map().get(plugin.id)
        if choice is None:
            # A folder you load yourself starts on, and so do first-party plugins that say so; others off.
            # Only plugins shipped with Cahier may start on: an installed one is the user's choice.
            return plugin.origin == "developer" or (plugin.origin in ("system", "builtin") and plugin.manifest["enabledByDefault"])
        return bool(choice)

    def needs_trust(self, plugin):
        """A native plugin the user installed must be trusted, per exact version of its files."""
        if plugin.runtime != "native" or plugin.origin in ("system", "builtin", "developer"):
            return False
        trusted = (self.store.get_setting("plugins.trusted", {}) or {}).get(plugin.id)
        return trusted != tree_hash(plugin.folder)

    def set_enabled(self, plugin_id, enabled, trust=False):
        plugin = self._get(plugin_id)
        if enabled and plugin.manifest is None:
            raise ValueError(plugin.error or "This plugin can't be loaded")
        if enabled and self.needs_trust(plugin):
            if not trust:
                raise PermissionError("needs-trust")
            trusted = self.store.get_setting("plugins.trusted", {}) or {}
            trusted[plugin.id] = tree_hash(plugin.folder)
            self.store.set_setting("plugins.trusted", trusted)
        state = self._enabled_map()
        state[plugin.id] = bool(enabled)
        self.store.set_setting("plugins.enabled", state)
        if plugin.runtime == "native":
            (self.activate_native if enabled else self.deactivate_native)(plugin)
        return self.describe(plugin)

    def _get(self, plugin_id):
        plugin = self.plugins.get(plugin_id)
        if plugin is None:
            raise KeyError(f"No plugin {plugin_id}")
        return plugin

    def enabled_plugin(self, plugin_id):
        plugin = self._get(plugin_id)
        if not self.is_enabled(plugin):
            raise PermissionError(f"The plugin {plugin_id} is off")
        return plugin

    def describe(self, plugin):
        m = plugin.manifest or {}
        return {
            "id": plugin.id, "origin": plugin.origin, "folder": plugin.folder, "error": plugin.error,
            "manifest": m or None, "enabled": self.is_enabled(plugin), "needsTrust": self.needs_trust(plugin),
            "permissions": [{"id": p, "label": describe_permission(p)} for p in m.get("permissions", [])],
            "nativeError": plugin.native_error, "removable": plugin.origin == "user",
        }

    def list(self):
        return [self.describe(p) for p in sorted(self.plugins.values(), key=lambda p: (p.manifest or {}).get("name", p.id).lower())]

    # -------------------------------------------------------- native plugins

    def activate_all(self):
        for plugin in self.plugins.values():
            if plugin.runtime == "native" and self.is_enabled(plugin) and not self.needs_trust(plugin):
                self.activate_native(plugin)

    def activate_native(self, plugin):
        if plugin.native is not None or plugin.runtime != "native":
            return
        plugin.native_error = None
        if not plugin.manifest["main"]:
            plugin.native = PAGE_ONLY  # only page code, which the page loads itself
            return
        name = "cahier_plugin_" + re.sub(r"\W", "_", plugin.id)
        try:
            spec = importlib.util.spec_from_file_location(name, os.path.join(plugin.folder, plugin.manifest["main"]))
            module = importlib.util.module_from_spec(spec)
            sys.modules[name] = module
            spec.loader.exec_module(module)
            if not callable(getattr(module, "activate", None)):
                raise ManifestError(f"{plugin.manifest['main']} has no activate(host) function")
            module.activate(NativeHost(self, plugin))
            plugin.native = module
        except Exception as exc:  # boundary: a plugin's code may fail in any way; it is shown in Settings
            traceback.print_exc()
            plugin.native_error = f"{type(exc).__name__}: {exc}"
            self._unregister(plugin)

    def deactivate_native(self, plugin):
        module, plugin.native = plugin.native, None
        if module is not None and callable(getattr(module, "deactivate", None)):
            try:
                module.deactivate()
            except Exception:  # boundary: a plugin failing to stop must not stop the others
                traceback.print_exc()
        self._unregister(plugin)

    def _unregister(self, plugin):
        if self.bridge is not None:
            self.bridge.unregister_scope("plugin:" + plugin.id)

    # ------------------------------------------------------------ services

    def storage_get(self, plugin_id, key=None):
        self._get(plugin_id)
        return self.store.plugin_data(plugin_id, key)

    def storage_set(self, plugin_id, key, value):
        self.enabled_plugin(plugin_id)
        self.store.set_plugin_data(plugin_id, key, value)

    def storage_delete(self, plugin_id, key):
        self.enabled_plugin(plugin_id)
        self.store.delete_plugin_data(plugin_id, key)

    def fetch(self, plugin_id, url, options=None):
        """An HTTPS request for a plugin, to a host its manifest names. Returns status, headers and the
        body as text, or as base64 when it isn't text."""
        plugin = self.enabled_plugin(plugin_id)
        options = options or {}
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https":
            raise PermissionError("Plugins can only fetch https:// addresses")
        if not host_allowed(parts.hostname, plugin.manifest["permissions"]):
            raise PermissionError(f"{plugin.id} has no permission to connect to {parts.hostname}")
        method = str(options.get("method") or "GET").upper()
        if method not in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"):
            raise ValueError(f"Method {method} isn't allowed")
        body = options.get("body")
        data = body.encode("utf-8") if isinstance(body, str) else None
        headers = {str(k): str(v) for k, v in (options.get("headers") or {}).items()
                   if str(k).lower() not in ("cookie", "host")}
        headers.setdefault("User-Agent", f"{SLUG}/{__version__} plugin {plugin.id}")
        request = urllib.request.Request(url, data=data, method=method, headers=headers)
        opener = urllib.request.build_opener(_NoRedirectElsewhere(plugin.manifest["permissions"]))
        try:
            with opener.open(request, timeout=30) as resp:
                raw = resp.read(FETCH_MAX + 1)
                status, resp_headers = resp.status, dict(resp.headers)
        except urllib.error.HTTPError as exc:
            raw, status, resp_headers = exc.read(FETCH_MAX + 1), exc.code, dict(exc.headers)
        if len(raw) > FETCH_MAX:
            raise ValueError("The answer is larger than 5 MB")
        try:
            return {"status": status, "headers": resp_headers, "text": raw.decode("utf-8")}
        except UnicodeDecodeError:
            return {"status": status, "headers": resp_headers, "base64": base64.b64encode(raw).decode()}

    def notify(self, plugin_id, title, body=""):
        plugin = self.enabled_plugin(plugin_id)
        if not plugin.has("notifications"):
            raise PermissionError(f"{plugin.id} has no permission to show notifications")
        from gi.repository import Gio
        note = Gio.Notification.new(str(title)[:200])
        if body:
            note.set_body(str(body)[:1000])
        app = self.win.get_application() if self.win else None
        if app is not None:
            app.send_notification(f"plugin-{plugin.id}-{int(time.time() * 1000)}", note)

    def pick_files(self, plugin_id, options=None):
        """Files the user picks in the system's file chooser, read for the plugin."""
        plugin = self.enabled_plugin(plugin_id)
        if not plugin.has("files:pick"):
            raise PermissionError(f"{plugin.id} has no permission to read files you choose")
        options = options or {}
        title = str(options.get("title") or f"Choose Files for {plugin.manifest['name']}")[:100]
        if self.test_pick:  # page tests: every file in the folder, no dialog
            paths = sorted(os.path.join(self.test_pick, n) for n in os.listdir(self.test_pick)
                           if os.path.isfile(os.path.join(self.test_pick, n)))
        else:
            paths = self.win.choose_open_paths(title, "_Open", None) if self.win else []
        out, total = [], 0
        for path in paths:
            size = os.path.getsize(path)
            total += size
            if total > PICK_MAX:
                raise ValueError("The chosen files are larger than 20 MB together")
            with open(path, "rb") as fh:
                data = fh.read()
            entry = {"name": os.path.basename(path), "size": size}
            try:
                entry["text"] = data.decode("utf-8")
            except UnicodeDecodeError:
                entry["base64"] = base64.b64encode(data).decode()
            out.append(entry)
        return out

    # Text is read as text; these are read as base64, for photos and attachments; anything else is listed only.
    TEXT_TYPES = {".md", ".markdown", ".txt", ".html", ".htm", ".json", ".enex", ".csv", ".xml"}
    BINARY_TYPES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".heic", ".pdf"}
    FOLDER_FILES_MAX = 5000

    def pick_folder(self, plugin_id, options=None):
        """A folder the user picks, read for the plugin: every file below it (hidden folders such as .obsidian
        and .git left out) as {path, name, size, modified, text | base64}; text for notes, base64 for photos
        and other attachments, nothing else read. Limited to 5000 files and 50 MB."""
        plugin = self.enabled_plugin(plugin_id)
        if not plugin.has("files:pick"):
            raise PermissionError(f"{plugin.id} has no permission to read files you choose")
        options = options or {}
        title = str(options.get("title") or f"Choose a Folder for {plugin.manifest['name']}")[:100]
        folder = self.test_pick or (self.win.choose_folder(title, "_Open") if self.win else None)
        if not folder:
            return None
        out, total = [], 0
        for root, dirs, names in os.walk(folder):
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for name in sorted(names):
                if name.startswith("."):
                    continue
                path = os.path.join(root, name)
                ext = os.path.splitext(name)[1].lower()
                stat = os.stat(path)
                entry = {"path": os.path.relpath(path, folder), "name": name, "size": stat.st_size, "modified": stat.st_mtime}
                if ext in self.TEXT_TYPES or ext in self.BINARY_TYPES:
                    total += stat.st_size
                    if total > ARCHIVE_MAX:
                        raise ValueError("The folder holds more than 50 MB of notes and photos")
                    with open(path, "rb") as fh:
                        data = fh.read()
                    if ext in self.TEXT_TYPES:
                        entry["text"] = data.decode("utf-8", errors="replace")
                    else:
                        entry["base64"] = base64.b64encode(data).decode()
                out.append(entry)
                if len(out) > self.FOLDER_FILES_MAX:
                    raise ValueError("The folder holds more than 5000 files")
        return {"name": os.path.basename(os.path.normpath(folder)), "files": out}

    def page_assets(self):
        """Scripts and styles that turned-on native plugins add to the app's page: [(id, scripts, styles)].
        Native plugins have full access anyway; this lets them extend the page itself (the iCloud place)."""
        out = []
        for plugin in self.plugins.values():
            m = plugin.manifest
            if m and m["runtime"] == "native" and self.is_enabled(plugin) and not self.needs_trust(plugin) \
                    and plugin.native is not None and (m["page"] or m["pageStyles"]):
                out.append((plugin.id, m["page"], m["pageStyles"]))
        return out

    # --------------------------------------------------- files of web plugins

    def serve(self, path):
        """cahier://plugin/<id>/<file> for the page: an enabled web plugin's files, and its frame."""
        from ..scheme import mime_type, resolve_in
        from ..paths import WEB_DIR
        parts = path.lstrip("/").split("/", 1)
        if len(parts) != 2:
            return None
        plugin = self.plugins.get(parts[0])
        if plugin is None or not self.is_enabled(plugin) or self.needs_trust(plugin):
            return None
        # A native plugin's page code runs with full trust, so its other files (the fonts its styles name)
        # may be served too; one without page code serves only its script.
        if plugin.runtime == "native" and not plugin.manifest["page"] and not plugin.manifest["pageStyles"] \
                and parts[1] not in (plugin.manifest.get("script"), "__frame.html", "__runtime.js"):
            return None
        if parts[1] == "__frame.html":
            return frame_html(plugin).encode("utf-8"), "text/html"
        if parts[1] == "__runtime.js":
            with open(os.path.join(WEB_DIR, "js", FRAME_RUNTIME), "rb") as fh:
                return fh.read(), "text/javascript"
        found = resolve_in(plugin.folder, parts[1])
        if found is None:
            return None
        with open(found, "rb") as fh:
            return fh.read(), mime_type(found)

    # --------------------------------------------------- install and remove

    def add_dev_folder(self, folder):
        load_manifest(folder)  # refuse a folder that isn't a plugin, with the reason
        folders = self.store.get_setting("plugins.devFolders", []) or []
        if folder not in folders:
            folders.append(folder)
            self.store.set_setting("plugins.devFolders", folders)
        self.discover()
        return self.describe(next(p for p in self.plugins.values() if p.folder == folder) if any(
            p.folder == folder for p in self.plugins.values()) else Plugin(folder, "developer", error="shadowed"))

    def remove_dev_folder(self, folder):
        folders = [f for f in self.store.get_setting("plugins.devFolders", []) or [] if f != folder]
        self.store.set_setting("plugins.devFolders", folders)
        self.discover()

    def install_archive(self, archive):
        """Install a plugin from a .zip (made with `cahier --pack-plugin`) into the user's plugin folder.
        Returns its description; it starts off, so the user sees its permissions before turning it on."""
        if os.path.getsize(archive) > ARCHIVE_MAX:
            raise ValueError("The plugin archive is larger than 50 MB")
        with tempfile.TemporaryDirectory(dir=self.store.data_dir) as tmp:
            target = os.path.join(tmp, "plugin")
            extract_safely(archive, target)
            manifest = load_manifest(target)
            os.makedirs(self.user_dir, exist_ok=True)
            final = os.path.join(self.user_dir, manifest["id"])
            old = final + ".old"
            if os.path.exists(final):
                shutil.rmtree(old, ignore_errors=True)
                os.rename(final, old)
            os.rename(target, final)
            shutil.rmtree(old, ignore_errors=True)
        state = self._enabled_map()
        state[manifest["id"]] = False
        self.store.set_setting("plugins.enabled", state)
        self.discover()
        return self.describe(self._get(manifest["id"]))

    def remove(self, plugin_id):
        plugin = self._get(plugin_id)
        if plugin.origin != "user":
            raise PermissionError("Only plugins you installed yourself can be removed here")
        self.deactivate_native(plugin)
        shutil.rmtree(plugin.folder)
        self.store.delete_plugin_data(plugin_id)
        for key in ("plugins.enabled", "plugins.trusted"):
            state = self.store.get_setting(key, {}) or {}
            state.pop(plugin_id, None)
            self.store.set_setting(key, state)
        self.discover()


class _NoRedirectElsewhere(urllib.request.HTTPRedirectHandler):
    """Follow a redirect only to a host the plugin may reach, and only over https."""

    def __init__(self, permissions):
        self.permissions = permissions

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parts = urllib.parse.urlsplit(newurl)
        if parts.scheme != "https" or not host_allowed(parts.hostname, self.permissions):
            raise PermissionError(f"Redirect to {parts.hostname} isn't allowed for this plugin")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class NativeHost:
    """What a native plugin's activate(host) gets. Native plugins run with full access; this is the
    supported way to reach the app, so they keep working when its insides change."""

    def __init__(self, plugins, plugin):
        self._plugins = plugins
        self._plugin = plugin
        self.id = plugin.id
        self.folder = plugin.folder
        self.api_version = 1
        # Full access: the app's window and store. Their insides can change between versions; first-party
        # plugins move with them, others should prefer the calls below.
        self.window = plugins.win
        self.store = plugins.store
        self.data_dir = os.path.join(plugins.store.data_dir, "plugin-data", plugin.id)

    def register_method(self, name, fn):
        """Make fn callable from this plugin's own web part: cahier.native.call(name, ...args)."""
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$", name):
            raise ValueError(f"Method name {name!r}: letters, digits and _ only")
        if self._plugins.bridge is not None:
            self._plugins.bridge.register(f"plugin.{self.id}.{name}", fn, scope="plugin:" + self.id)

    # The same storage as cahier.storage in the plugin's web part (keys there are stored as "data:<key>").
    def storage_get(self, key=None):
        if key is not None:
            return self._plugins.store.plugin_data(self.id, "data:" + key)
        return {k[5:]: v for k, v in self._plugins.store.plugin_data(self.id).items() if k.startswith("data:")}

    def storage_set(self, key, value):
        self._plugins.store.set_plugin_data(self.id, "data:" + key, value)

    def register_source(self, source, folders=None, read_only=True):
        """Notes this plugin mirrors from elsewhere get this source (and are read-only if asked). The store
        remembers it, so the notes stay read-only (and out of Local) while the plugin is off."""
        self._plugins.store.register_source(source, folders, read_only)

    def emit(self, event, data=None):
        """Send an event to the page; this plugin's web part receives it with cahier.on(event, ...)."""
        if self._plugins.win is not None:
            self._plugins.win.eval_js(f"window.N && N.plugins && N.plugins.nativeEvent({json.dumps(self.id)}, "
                                      f"{json.dumps(str(event))}, {json.dumps(data)})")

    def log(self, *parts):
        print(f"[plugin {self.id}]", *parts, file=sys.stderr)


def frame_html(plugin):
    """The page a web plugin runs in: its own sandboxed frame, with no network and no access to the app."""
    pid = urllib.parse.quote(plugin.id)
    m = plugin.manifest
    main = m.get("main") if m["runtime"] == "web" else m.get("script")
    scripts = f'<script src="cahier://plugin/{pid}/__runtime.js"></script>'
    if main:
        scripts += f'\n<script src="cahier://plugin/{pid}/{urllib.parse.quote(main)}"></script>'
    scripts += '\n<script>/* blocked by the policy above: inline code never runs */</script>'
    return f"""<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src cahier:; style-src 'unsafe-inline'; img-src data: blob:">
<title>{plugin.manifest['name']}</title></head>
<body data-plugin="{plugin.id}">
{scripts}
</body></html>"""


def extract_safely(archive, target):
    """Unzip a plugin into target: no paths outside it, no links, no device files, bounded size. The
    plugin's files may sit at the top of the archive or in one folder."""
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        if len(infos) > ARCHIVE_FILES:
            raise ValueError("The plugin archive has too many files")
        if sum(i.file_size for i in infos) > ARCHIVE_MAX:
            raise ValueError("The plugin is larger than 50 MB unpacked")
        names = [i.filename for i in infos if not i.is_dir()]
        prefix = ""
        if "plugin.json" not in names:
            tops = {n.split("/", 1)[0] for n in names}
            if len(tops) == 1 and f"{next(iter(tops))}/plugin.json" in names:
                prefix = next(iter(tops)) + "/"
        os.makedirs(target)
        root = os.path.realpath(target)
        for info in infos:
            if info.is_dir():
                continue
            mode = (info.external_attr >> 16) & 0o170000
            if mode and mode != 0o100000:  # only regular files: no symlinks or devices
                raise ValueError(f"{info.filename} isn't a regular file")
            name = info.filename
            if prefix:
                if not name.startswith(prefix):
                    continue
                name = name[len(prefix):]
            if name.startswith("/") or "\\" in name or ".." in name.split("/"):
                raise ValueError(f"{info.filename} points outside the plugin")
            dest = os.path.realpath(os.path.join(target, name))
            if not dest.startswith(root + os.sep):
                raise ValueError(f"{info.filename} points outside the plugin")
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with z.open(info) as src, open(dest, "wb") as out:
                shutil.copyfileobj(src, out)


def pack(folder, out_dir=None):
    """`cahier --pack-plugin <folder>`: check the plugin and zip it as <id>-<version>.zip, reproducibly
    (sorted, fixed dates). Returns (path, sha256)."""
    manifest = load_manifest(folder)
    out_dir = out_dir or os.getcwd()
    path = os.path.join(out_dir, f"{manifest['id']}-{manifest['version']}.zip")
    files = []
    for root, dirs, names in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "__pycache__")
        for n in sorted(names):
            if not n.startswith(".") and not n.endswith(".pyc"):
                files.append(os.path.join(root, n))
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for f in files:
            info = zipfile.ZipInfo(os.path.relpath(f, folder), date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            with open(f, "rb") as fh:
                z.writestr(info, fh.read())
    with open(path, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()
    return path, digest
