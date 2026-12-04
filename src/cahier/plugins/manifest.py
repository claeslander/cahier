"""plugin.json: what a plugin is, what it may do and what it adds. Checked strictly, so a mistake shows
up as a clear message in Settings → Plugins instead of a plugin that half works.

    {
      "id": "org.example.wordcount",       reverse-DNS style, unique
      "name": "Word Count",
      "version": "1.0.0",
      "api": 1,                            the plugin API version it was written for
      "runtime": "web" | "native",         sandboxed JavaScript, or Python with full access
      "main": "main.js" | "plugin.py",     optional for a web plugin that only declares things, and for a
                                           native one that only adds page code
      "enabledByDefault": true,            first-party plugins shipped with Cahier: on until turned off
      "script": "web.js",                  native plugins: an optional web part, sandboxed like a web plugin
      "page": ["page.js"],                 native plugins: scripts that run in the app's own page (trusted)
      "pageStyles": ["page.css"],          native plugins: styles for the app's own page
      "styles": ["style.css"],             web plugins: CSS for its blocks
      "description", "author", "license", "homepage",
      "permissions": ["notes:read", "network:api.example.com", ...],
      "activation": "startup" | "lazy",    lazy (default): the code starts when first needed
      "contributes": { "commands", "slash", "menus", "blocks", "settings", "inputRules" }
    }
"""

import json
import os
import re

API_VERSIONS = (1,)  # the plugin API versions this app supports
MAX_MANIFEST = 256 * 1024

ID_RE = re.compile(r"^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z0-9]+(?:[.-][a-z0-9]+)*$")
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$")
LOCAL_ID = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")
HOST_RE = re.compile(r"^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$")
KEY_RE = re.compile(r"^(Ctrl\+|Alt\+|Shift\+)+.{1,12}$")
REL_PATH = re.compile(r"^(?!/)(?!.*(^|/)\.\.(/|$))[\w./-]{1,200}$")

PERMISSIONS = {
    "notes:read": "Read your notes (never locked ones)",
    "notes:write": "Change your notes, and type into the open note",
    "notes:create": "Create new notes",
    "clipboard": "Copy text to the clipboard",
    "notifications": "Show notifications",
    "files:pick": "Read files that you choose",
}
MENUS = ("more", "share", "media", "note", "selection", "folder")
SETTING_TYPES = ("string", "text", "boolean", "number", "choice")


class ManifestError(ValueError):
    pass


def describe_permission(perm):
    if perm.startswith("network:"):
        return "Connect to " + perm[len("network:"):]
    if perm == "full-access":
        return "Full access: everything your user account can do"
    return PERMISSIONS.get(perm, perm)


def _str(data, key, required=True, max_len=200):
    value = data.get(key)
    if value is None and not required:
        return ""
    if not isinstance(value, str) or not value.strip() or len(value) > max_len:
        raise ManifestError(f'"{key}" must be text of at most {max_len} characters')
    return value.strip()


def _rel(path, what):
    if not isinstance(path, str) or not REL_PATH.match(path):
        raise ManifestError(f"{what} must be a path inside the plugin's folder, got {path!r}")
    return path


def _list(value, what, max_items=50):
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > max_items:
        raise ManifestError(f'"{what}" must be a list of at most {max_items} entries')
    return value


def _flag(data, key):
    value = data.get(key, False)
    if not isinstance(value, bool):
        raise ManifestError(f'"{key}" must be true or false')
    return value


def validate(data, folder=None):
    """Check a parsed plugin.json; returns a clean copy with defaults filled in."""
    if not isinstance(data, dict):
        raise ManifestError("plugin.json must hold an object")
    out = {}
    out["id"] = _str(data, "id", max_len=100)
    if not ID_RE.match(out["id"]):
        raise ManifestError('"id" must look like org.example.myplugin (lower case, dots)')
    out["name"] = _str(data, "name", max_len=60)
    out["version"] = _str(data, "version", max_len=40)
    if not VERSION_RE.match(out["version"]):
        raise ManifestError('"version" must look like 1.2.0')
    api = data.get("api")
    if api not in API_VERSIONS:
        raise ManifestError(f'"api" is {api!r}; this version of the app supports plugin API {", ".join(map(str, API_VERSIONS))}')
    out["api"] = api
    runtime = data.get("runtime", "web")
    if runtime not in ("web", "native"):
        raise ManifestError('"runtime" must be "web" or "native"')
    out["runtime"] = runtime
    for key, limit in (("description", 500), ("author", 100), ("license", 60), ("homepage", 300)):
        out[key] = _str(data, key, required=False, max_len=limit)
    if out["homepage"] and not out["homepage"].startswith("https://"):
        raise ManifestError('"homepage" must be an https:// address')

    main = data.get("main")
    if main is not None:
        main = _rel(main, '"main"')
        if runtime == "web" and not main.endswith(".js"):
            raise ManifestError('"main" of a web plugin must be a .js file')
        if runtime == "native" and not main.endswith(".py"):
            raise ManifestError('"main" of a native plugin must be a .py file')
    out["main"] = main
    script = data.get("script")
    if script is not None:
        if runtime != "native":
            raise ManifestError('"script" is for native plugins; a web plugin\'s code is its "main"')
        script = _rel(script, '"script"')
        if not script.endswith(".js"):
            raise ManifestError('"script" must be a .js file')
    out["script"] = script
    for key, ext in (("page", ".js"), ("pageStyles", ".css")):
        paths = [_rel(p, f'"{key}"') for p in _list(data.get(key), key, 10)]
        if paths and runtime != "native":
            raise ManifestError(f'"{key}" is for native plugins: a web plugin never runs in the app\'s page')
        if any(not p.endswith(ext) for p in paths):
            raise ManifestError(f'"{key}" must be {ext} files')
        out[key] = paths
    if runtime == "native" and not main and not out["page"]:
        raise ManifestError('a native plugin needs "main" (its .py file) or "page" (code for the app\'s page)')
    out["enabledByDefault"] = _flag(data, "enabledByDefault")
    out["styles"] = [_rel(p, '"styles"') for p in _list(data.get("styles"), "styles", 10)]
    if any(not p.endswith(".css") for p in out["styles"]):
        raise ManifestError('"styles" must be .css files')
    if folder is not None:
        for path in [p for p in [main, script] + out["styles"] + out["page"] + out["pageStyles"] if p]:
            if not os.path.isfile(os.path.join(folder, path)):
                raise ManifestError(f"{path} is missing")

    perms = []
    for p in _list(data.get("permissions"), "permissions", 30):
        if not isinstance(p, str):
            raise ManifestError("permissions must be text")
        if p.startswith("network:"):
            if not HOST_RE.match(p[len("network:"):]):
                raise ManifestError(f"{p}: name a host, such as network:api.example.com")
        elif p not in PERMISSIONS:
            raise ManifestError(f"Unknown permission {p}")
        perms.append(p)
    if runtime == "native":
        perms.append("full-access")
    out["permissions"] = sorted(set(perms))
    activation = data.get("activation", "lazy")
    if activation not in ("lazy", "startup"):
        raise ManifestError('"activation" must be "lazy" or "startup"')
    out["activation"] = activation
    web_code = main if runtime == "web" else script
    out["contributes"] = _contributes(data.get("contributes") or {}, has_code=web_code is not None)
    return out


def _contributes(c, has_code):
    if not isinstance(c, dict):
        raise ManifestError('"contributes" must be an object')
    unknown = set(c) - {"commands", "slash", "menus", "blocks", "settings", "inputRules"}
    if unknown:
        raise ManifestError(f'Unknown entry in "contributes": {", ".join(sorted(unknown))}')
    out = {"commands": [], "slash": [], "menus": {}, "blocks": [], "settings": [], "inputRules": []}
    for cmd in _list(c.get("commands"), "commands"):
        if not isinstance(cmd, dict):
            raise ManifestError("each command must be an object")
        entry = {"id": _str(cmd, "id", max_len=40), "title": _str(cmd, "title", max_len=80),
                 "icon": _str(cmd, "icon", required=False, max_len=30)}
        if not LOCAL_ID.match(entry["id"]):
            raise ManifestError(f"Command id {entry['id']!r}: letters, digits, - and _ only")
        key = cmd.get("key")
        if key is not None and (not isinstance(key, str) or not KEY_RE.match(key)):
            raise ManifestError(f"Command {entry['id']}: key must look like Ctrl+Alt+K")
        entry["key"] = key
        out["commands"].append(entry)
    ids = {cmd["id"] for cmd in out["commands"]}
    if out["commands"] and not has_code:
        raise ManifestError('commands need code: add "main" (a native plugin: "script")')

    for s in _list(c.get("slash"), "slash"):
        if not isinstance(s, dict) or s.get("command") not in ids:
            raise ManifestError("each slash entry needs the id of one of the plugin's commands")
        words = [w for w in _list(s.get("keywords"), "keywords", 20) if isinstance(w, str)]
        out["slash"].append({"command": s["command"], "keywords": " ".join(words)[:200]})

    menus = c.get("menus") or {}
    if not isinstance(menus, dict) or set(menus) - set(MENUS):
        raise ManifestError(f'"menus" may name: {", ".join(MENUS)}')
    for menu, items in menus.items():
        out["menus"][menu] = []
        for item in _list(items, f"menus.{menu}", 20):
            if not isinstance(item, dict) or item.get("command") not in ids:
                raise ManifestError(f"menus.{menu}: each entry needs the id of one of the plugin's commands")
            out["menus"][menu].append({"command": item["command"]})

    for b in _list(c.get("blocks"), "blocks", 20):
        if not isinstance(b, dict):
            raise ManifestError("each block must be an object")
        entry = {"type": _str(b, "type", max_len=40), "title": _str(b, "title", max_len=60)}
        if not LOCAL_ID.match(entry["type"]):
            raise ManifestError(f"Block type {entry['type']!r}: letters, digits, - and _ only")
        out["blocks"].append(entry)
    if out["blocks"] and not has_code:
        raise ManifestError('blocks need code: add "main" (a native plugin: "script")')

    for s in _list(c.get("settings"), "settings", 30):
        if not isinstance(s, dict):
            raise ManifestError("each setting must be an object")
        entry = {"key": _str(s, "key", max_len=40), "title": _str(s, "title", max_len=80),
                 "type": s.get("type", "string"), "description": _str(s, "description", required=False, max_len=300)}
        if not LOCAL_ID.match(entry["key"]):
            raise ManifestError(f"Setting key {entry['key']!r}: letters, digits, - and _ only")
        if entry["type"] not in SETTING_TYPES:
            raise ManifestError(f"Setting {entry['key']}: type must be one of {', '.join(SETTING_TYPES)}")
        if entry["type"] == "choice":
            choices = _list(s.get("choices"), "choices", 30)
            if not choices or not all(isinstance(x, str) for x in choices):
                raise ManifestError(f"Setting {entry['key']}: a choice needs a list of choices")
            entry["choices"] = choices
        default = s.get("default")
        expected = {"string": str, "text": str, "boolean": bool, "number": (int, float), "choice": str}[entry["type"]]
        if default is not None and not isinstance(default, expected):
            raise ManifestError(f"Setting {entry['key']}: the default doesn't match its type")
        entry["default"] = default
        out["settings"].append(entry)

    for r in _list(c.get("inputRules"), "inputRules", 100):
        if not isinstance(r, dict):
            raise ManifestError("each input rule must be an object")
        match, replace = r.get("match"), r.get("replace")
        if not isinstance(match, str) or not 1 < len(match) <= 20 or not isinstance(replace, str) or len(replace) > 20:
            raise ManifestError("an input rule turns a typed text of 2 to 20 characters (match) into up to 20 (replace)")
        out["inputRules"].append({"match": match, "replace": replace})
    return out


def load(folder):
    """Read and check folder/plugin.json."""
    path = os.path.join(folder, "plugin.json")
    try:
        if os.path.getsize(path) > MAX_MANIFEST:
            raise ManifestError("plugin.json is too large")
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        raise ManifestError("No plugin.json in this folder") from None
    except (OSError, ValueError) as exc:
        raise ManifestError(f"plugin.json can't be read: {exc}") from None
    return validate(data, folder)
