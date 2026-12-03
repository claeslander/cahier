import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from cahier.bridge import Bridge  # noqa: E402
from cahier.scheme import resolve_in  # noqa: E402


class Target:
    def add(self, a, b):
        return a + b

    def fail(self):
        raise PermissionError("locked")

    def _private(self):
        return "secret"


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.sent = []
        self.bridge = Bridge(self.sent.append)
        self.bridge.register_object(Target())

    def call(self, method, *args, token=None):
        msg = {"id": 1, "method": method, "args": list(args), "token": self.bridge.token if token is None else token}
        return self.bridge.handle(json.dumps(msg))

    def test_calls_with_the_token(self):
        self.assertIn("N._resolve(1, true, 5)", self.call("add", 2, 3))

    def test_drops_messages_without_the_token(self):
        self.assertIsNone(self.call("add", 2, 3, token="guess"))
        self.assertIsNone(self.call("add", 2, 3, token=""))
        self.assertEqual(self.sent, [])

    def test_private_and_unknown_methods(self):
        self.assertIn("false", self.call("_private"))
        self.assertIn("Unknown method", self.call("nope"))

    def test_errors_come_back(self):
        self.assertIn('N._resolve(1, false, "locked")', self.call("fail"))

    def test_token_reaches_the_top_frame_script(self):
        self.assertIn(self.bridge.token, self.bridge.top_frame_script())
        self.assertNotEqual(Bridge(print).token, self.bridge.token)

    def test_scopes(self):
        self.bridge.register("plugin.x.hello", lambda: "hi", scope="plugin:x")
        with self.assertRaises(ValueError):
            self.bridge.register("add", lambda: 0, scope="plugin:x")
        self.bridge.unregister_scope("plugin:x")
        self.assertNotIn("plugin.x.hello", self.bridge.methods())


class SchemePathTest(unittest.TestCase):
    def test_stays_inside_the_root(self):
        with tempfile.TemporaryDirectory() as d:
            root = os.path.join(d, "web")
            os.makedirs(os.path.join(root, "js"))
            for name in ("index.html", "js/app.js"):
                open(os.path.join(root, name), "w").close()
            open(os.path.join(d, "secret.txt"), "w").close()
            self.assertEqual(resolve_in(root, "/"), os.path.join(root, "index.html"))
            self.assertEqual(resolve_in(root, "/js/app.js"), os.path.join(root, "js", "app.js"))
            for bad in ("/../secret.txt", "/js/../../secret.txt", "/%2e%2e/secret.txt", "/missing.js"):
                self.assertIsNone(resolve_in(root, bad), bad)
            os.symlink(os.path.join(d, "secret.txt"), os.path.join(root, "link.txt"))
            self.assertIsNone(resolve_in(root, "/link.txt"))


if __name__ == "__main__":
    unittest.main()
