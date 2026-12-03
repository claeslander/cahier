"""The JSON bridge between the page and Python.

The page posts {id, method, args, token} to the "bridge" message handler; Python runs the method and
answers through N._resolve(id, ok, value).

Who may call: WebKit makes window.webkit.messageHandlers available in every frame of the page,
including the sandboxed frames plugins run in, so a message alone proves nothing about who sent it.
Python injects a random token into the app's own top frame only (top_frame_script), bridge.js takes
it out of the global scope before any other script runs, and a message without that token is
dropped. Plugins reach Python only through the page, which checks their permissions (plugins.js).
"""

import hmac
import json
import secrets
import sys
import traceback


class Bridge:
    def __init__(self, eval_js):
        self.token = secrets.token_hex(32)
        self._eval_js = eval_js
        self._methods = {}  # name -> (callable, scope)

    # ------------------------------------------------------------ registry

    def register(self, name, fn, scope="core"):
        if name in self._methods and self._methods[name][1] != scope:
            raise ValueError(f"Bridge method {name} is already registered by {self._methods[name][1]}")
        self._methods[name] = (fn, scope)

    def register_object(self, obj, scope="core", prefix=""):
        """Register every public method of obj (as N.call("<prefix><name>", ...))."""
        for name in dir(type(obj)):
            if not name.startswith("_") and callable(getattr(obj, name)):
                self.register(prefix + name, getattr(obj, name), scope)

    def unregister_scope(self, scope):
        for name in [n for n, (_fn, s) in self._methods.items() if s == scope]:
            del self._methods[name]

    def methods(self, scope=None):
        return sorted(n for n, (_fn, s) in self._methods.items() if scope is None or s == scope)

    # ------------------------------------------------------------ messages

    def top_frame_script(self):
        """JavaScript for the app's top frame only, run before the page's own scripts."""
        return f"Object.defineProperty(window, '__bridgeToken', {{ value: {json.dumps(self.token)}, configurable: true }});"

    def handle(self, raw):
        """Run one message from the page (raw JSON text). Returns the reply sent, for tests."""
        try:
            msg = json.loads(raw)
            if not isinstance(msg, dict):
                raise ValueError("not an object")
        except ValueError:  # malformed JSON (json.JSONDecodeError is a ValueError)
            traceback.print_exc()
            return None
        if not hmac.compare_digest(str(msg.get("token") or ""), self.token):
            print("bridge: dropped a message without the app's token (method %r)" % msg.get("method"), file=sys.stderr)
            return None
        call_id, method, args = msg.get("id"), msg.get("method"), msg.get("args") or []
        entry = self._methods.get(method)
        if entry is None or not isinstance(args, list):
            return self._reply(call_id, False, f"Unknown method {method}")
        try:
            value = entry[0](*args)
        except PermissionError as exc:
            return self._reply(call_id, False, str(exc) or "locked")
        except Exception as exc:  # boundary: any failure of a call goes back to the page as its error
            traceback.print_exc()
            return self._reply(call_id, False, str(exc))
        return self._reply(call_id, True, value)

    def _reply(self, call_id, ok, value):
        if call_id is None:
            return None
        script = f"window.N && N._resolve({json.dumps(call_id)}, {'true' if ok else 'false'}, {json.dumps(value)})"
        self._eval_js(script)
        return script
