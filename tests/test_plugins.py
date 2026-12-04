import json
import os
import shutil
import stat
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from cahier.bridge import Bridge  # noqa: E402
from cahier.plugins import ManifestError, PluginHost, extract_safely, host_allowed, pack, validate  # noqa: E402
from cahier.plugins import host as host_module  # noqa: E402
from cahier.store import Store  # noqa: E402

EXAMPLES = os.path.join(os.path.dirname(__file__), "..", "examples", "plugins")


def manifest(**over):
    m = {"id": "org.example.test", "name": "Test", "version": "1.0.0", "api": 1, "runtime": "web"}
    m.update(over)
    return m


class ManifestTest(unittest.TestCase):
    def test_minimal_and_defaults(self):
        out = validate(manifest())
        self.assertEqual(out["activation"], "lazy")
        self.assertEqual(out["permissions"], [])
        self.assertEqual(out["contributes"]["commands"], [])

    def test_errors_say_what_is_wrong(self):
        bad = [
            (manifest(id="Test"), '"id"'),
            (manifest(version="one"), '"version"'),
            (manifest(api=2), "plugin API"),
            (manifest(runtime="exe"), '"runtime"'),
            (manifest(main="../x.js"), "inside the plugin"),
            (manifest(main="main.py"), ".js"),
            (manifest(runtime="native"), '"main"'),
            (manifest(runtime="native", page=["p.css"]), ".js"),
            (manifest(enabledByDefault="yes"), "true or false"),
            (manifest(permissions=["root"]), "Unknown permission"),
            (manifest(permissions=["network:*"]), "name a host"),
            (manifest(homepage="http://x.org"), "https"),
            (manifest(script="x.js"), "native plugins"),
            (manifest(contributes={"commands": [{"id": "a", "title": "A"}]}), "need code"),
            (manifest(main="m.js", contributes={"slash": [{"command": "nope"}]}), "slash"),
            (manifest(main="m.js", contributes={"menus": {"toolbar": []}}), "menus"),
            (manifest(contributes={"inputRules": [{"match": "a", "replace": "b"}]}), "input rule"),
            (manifest(contributes={"settings": [{"key": "k", "title": "K", "type": "number", "default": "x"}]}), "default"),
            (manifest(contributes={"surprise": []}), "Unknown entry"),
        ]
        for data, words in bad:
            with self.assertRaises(ManifestError, msg=words) as ctx:
                validate(data)
            self.assertIn(words, str(ctx.exception))

    def test_native_gets_full_access(self):
        out = validate(manifest(runtime="native", main="plugin.py"))
        self.assertIn("full-access", out["permissions"])

    def test_examples_are_valid(self):
        from cahier.plugins.manifest import load
        for name in sorted(os.listdir(EXAMPLES)):
            load(os.path.join(EXAMPLES, name))


class HostTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(os.path.join(self.tmp.name, "data"))
        self.system = os.path.join(self.tmp.name, "system")
        os.makedirs(self.system)
        self._dirs = host_module.system_plugin_dirs
        host_module.system_plugin_dirs = lambda: [self.system]
        self.bridge = Bridge(lambda _s: None)

    def tearDown(self):
        host_module.system_plugin_dirs = self._dirs
        self.store.close()
        self.tmp.cleanup()

    def make(self, parent, folder, **over):
        path = os.path.join(parent, folder)
        os.makedirs(path, exist_ok=True)
        data = manifest(**over)
        with open(os.path.join(path, "plugin.json"), "w") as fh:
            json.dump(data, fh)
        for key in ("main", "script"):
            if data.get(key):
                with open(os.path.join(path, data[key]), "w") as fh:
                    fh.write(over.get("_code", "") if key == "main" else "")
        for name in data.get("page", []):
            with open(os.path.join(path, name), "w") as fh:
                fh.write("")
        return path

    def test_discovery_order_and_errors(self):
        user = os.path.join(self.store.data_dir, "plugins")
        self.make(self.system, "a", name="System copy")
        self.make(user, "a", name="User copy")
        broken = os.path.join(self.system, "broken")
        os.makedirs(broken)
        with open(os.path.join(broken, "plugin.json"), "w") as fh:
            fh.write("{not json")
        h = PluginHost(self.store)
        self.assertEqual(h.plugins["org.example.test"].manifest["name"], "User copy")
        self.assertEqual(len(h.shadowed), 1)
        self.assertIn("can't be read", h.plugins["broken"].error)

    def test_off_by_default_except_developer_folders(self):
        self.make(self.system, "a")
        h = PluginHost(self.store)
        self.assertFalse(h.is_enabled(h.plugins["org.example.test"]))
        dev = self.make(self.tmp.name, "dev", id="org.example.dev")
        h.add_dev_folder(dev)
        self.assertTrue(h.is_enabled(h.plugins["org.example.dev"]))
        h.set_enabled("org.example.test", True)
        self.assertTrue(PluginHost(self.store).is_enabled(PluginHost(self.store).plugins["org.example.test"]))

    def test_only_shipped_plugins_may_start_on(self):
        self.make(self.system, "a", enabledByDefault=True)
        h = PluginHost(self.store)
        self.assertTrue(h.is_enabled(h.plugins["org.example.test"]))
        h.set_enabled("org.example.test", False)
        self.assertFalse(PluginHost(self.store).is_enabled(PluginHost(self.store).plugins["org.example.test"]))
        self.make(os.path.join(self.store.data_dir, "plugins"), "u", id="org.example.user", enabledByDefault=True)
        self.assertFalse(PluginHost(self.store).is_enabled(PluginHost(self.store).plugins["org.example.user"]))

    def test_native_plugin_with_only_page_code(self):
        self.make(self.system, "p", runtime="native", page=["page.js"])
        h = PluginHost(self.store, self.bridge)
        h.set_enabled("org.example.test", True)
        h.activate_all()
        self.assertEqual(h.page_assets(), [("org.example.test", ["page.js"], [])])
        self.assertIsNotNone(h.serve("org.example.test/page.js"))

    def test_user_native_plugin_needs_trust_per_version(self):
        user = os.path.join(self.store.data_dir, "plugins")
        folder = self.make(user, "n", runtime="native", main="plugin.py",
                           _code="def activate(host):\n    host.register_method('ping', lambda: 'pong')\n")
        h = PluginHost(self.store, self.bridge)
        with self.assertRaises(PermissionError):
            h.set_enabled("org.example.test", True)
        h.set_enabled("org.example.test", True, trust=True)
        self.assertIn("plugin.org.example.test.ping", self.bridge.methods())
        with open(os.path.join(folder, "plugin.py"), "a") as fh:
            fh.write("# changed\n")
        h2 = PluginHost(self.store, Bridge(lambda _s: None))
        self.assertTrue(h2.needs_trust(h2.plugins["org.example.test"]))  # a changed file needs trust again
        h.set_enabled("org.example.test", False)
        self.assertNotIn("plugin.org.example.test.ping", self.bridge.methods())

    def test_broken_native_plugin_reports_its_error(self):
        self.make(self.system, "n", runtime="native", main="plugin.py", _code="raise RuntimeError('oops')\n")
        h = PluginHost(self.store, self.bridge)
        h.set_enabled("org.example.test", True)
        self.assertIn("oops", h.describe(h.plugins["org.example.test"])["nativeError"])

    def test_storage_and_limits(self):
        self.make(self.system, "a")
        h = PluginHost(self.store)
        with self.assertRaises(PermissionError):
            h.storage_set("org.example.test", "k", 1)  # off
        h.set_enabled("org.example.test", True)
        h.storage_set("org.example.test", "k", {"a": [1, 2]})
        self.assertEqual(h.storage_get("org.example.test", "k"), {"a": [1, 2]})
        with self.assertRaises(ValueError):
            h.storage_set("org.example.test", "big", "x" * (1 << 20))
        h.storage_delete("org.example.test", "k")
        self.assertIsNone(h.storage_get("org.example.test", "k"))

    def test_fetch_is_limited_to_declared_https_hosts(self):
        self.make(self.system, "a", permissions=["network:api.example.com", "network:*.example.org"])
        h = PluginHost(self.store)
        h.set_enabled("org.example.test", True)
        for url in ("http://api.example.com/x", "https://evil.com/x", "https://api.example.com.evil.com/x",
                    "file:///etc/passwd", "https://example.org/x"):
            with self.assertRaises(PermissionError, msg=url):
                h.fetch("org.example.test", url)
        self.assertTrue(host_allowed("a.b.example.org", ["network:*.example.org"]))
        self.assertTrue(host_allowed("API.example.com", ["network:api.example.com"]))
        self.assertFalse(host_allowed("example.com", ["network:api.example.com"]))

    def test_serves_only_enabled_web_plugins_inside_their_folder(self):
        folder = self.make(self.system, "a", main="main.js")
        with open(os.path.join(self.tmp.name, "secret.txt"), "w") as fh:
            fh.write("secret")
        h = PluginHost(self.store)
        self.assertIsNone(h.serve("/org.example.test/main.js"))  # off
        h.set_enabled("org.example.test", True)
        self.assertEqual(h.serve("/org.example.test/main.js")[1], "text/javascript")
        frame = h.serve("/org.example.test/__frame.html")[0].decode()
        self.assertIn("default-src 'none'", frame)
        self.assertNotIn("connect-src", frame)  # no network at all from the frame
        self.assertIsNone(h.serve("/org.example.test/../../secret.txt"))
        os.symlink(os.path.join(self.tmp.name, "secret.txt"), os.path.join(folder, "link.txt"))
        self.assertIsNone(h.serve("/org.example.test/link.txt"))


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def zip(self, entries, links=()):
        path = os.path.join(self.tmp.name, "p.zip")
        with zipfile.ZipFile(path, "w") as z:
            for name, data in entries.items():
                z.writestr(name, data)
            for name in links:
                info = zipfile.ZipInfo(name)
                info.external_attr = (stat.S_IFLNK | 0o777) << 16
                z.writestr(info, "/etc/passwd")
        return path

    def test_refuses_paths_outside_and_links(self):
        good = json.dumps(manifest())
        for entries, links in (({"plugin.json": good, "../evil.txt": "x"}, ()),
                               ({"plugin.json": good, "/abs.txt": "x"}, ()),
                               ({"plugin.json": good}, ("link.js",))):
            target = os.path.join(self.tmp.name, "out")
            shutil.rmtree(target, ignore_errors=True)
            with self.assertRaises(ValueError):
                extract_safely(self.zip(entries, links), target)
        self.assertFalse(os.path.exists(os.path.join(self.tmp.name, "evil.txt")))

    def test_one_top_folder_is_fine(self):
        target = os.path.join(self.tmp.name, "out")
        extract_safely(self.zip({"myplugin/plugin.json": json.dumps(manifest()), "myplugin/a/b.txt": "x"}), target)
        self.assertTrue(os.path.isfile(os.path.join(target, "plugin.json")))
        self.assertTrue(os.path.isfile(os.path.join(target, "a", "b.txt")))

    def test_pack_is_reproducible_and_installs(self):
        src = os.path.join(EXAMPLES, "callouts")
        a, ha = pack(src, self.tmp.name)
        os.rename(a, a + ".first")
        _b, hb = pack(src, self.tmp.name)
        self.assertEqual(ha, hb)
        store = Store(os.path.join(self.tmp.name, "data"))
        try:
            h = PluginHost(store)
            info = h.install_archive(a + ".first")
            self.assertEqual(info["id"], "org.cahier.example.callouts")
            self.assertFalse(info["enabled"])  # starts off: permissions are shown first
            self.assertEqual(info["origin"], "user")
            h.remove("org.cahier.example.callouts")
            self.assertNotIn("org.cahier.example.callouts", h.plugins)
        finally:
            store.close()


if __name__ == "__main__":
    unittest.main()
