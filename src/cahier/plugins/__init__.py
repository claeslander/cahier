"""The plugin system: manifests (manifest.py) and the host that finds and serves plugins (host.py).
The page side, with the sandbox and the permission checks, is web/js/plugins.js."""

from .host import NativeHost, Plugin, PluginHost, extract_safely, host_allowed, pack, tree_hash
from .manifest import API_VERSIONS, ManifestError, describe_permission, validate

__all__ = ["API_VERSIONS", "ManifestError", "NativeHost", "Plugin", "PluginHost", "describe_permission",
           "extract_safely", "host_allowed", "pack", "tree_hash", "validate"]
