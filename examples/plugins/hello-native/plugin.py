"""A native plugin runs inside the app, with full access. activate(host) is called when it is turned
on; host is the supported way to reach the app (see docs/plugins/api.md, "Native plugins")."""

import platform


def activate(host):
    def greet(name):
        host.storage_set("greeted", (host.storage_get("greeted") or 0) + 1)
        return f"Hello {name}, from Python {platform.python_version()}"

    host.register_method("greet", greet)  # callable from web.js as cahier.native.call("greet", ...)
    host.log("activated")


def deactivate():
    pass
