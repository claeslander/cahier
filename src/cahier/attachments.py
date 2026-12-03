"""Photos and files in notes: where they are stored, and the URIs notes use for them.

A note refers to a stored file by its name, never by its path:

    notes-file://attachment/<name>             a plain attachment: <data>/attachments/<name>
    notes-locked://attachment/<name>.locked    an encrypted one, shown in a locked note

Python serves both (scheme.py), so a note keeps working when the data folder moves: to another
computer, another user name, a Flatpak sandbox, or a new folder after a rename. Notes stored before
version 0.2 used file:// URIs with the full path; rewrite_legacy_uris() turns those into names.
"""

import html
import os
import re
import shutil
import sys
import traceback
import urllib.parse

from gi.repository import GLib

from .paths import runtime_path

FILE_SCHEME = "notes-file"
FILE_PREFIX = FILE_SCHEME + "://attachment/"
# Part of stored (encrypted) notes: never rename.
LOCKED_SCHEME = "notes-locked"
LOCKED_PREFIX = LOCKED_SCHEME + "://attachment/"
ATTACHMENT_REF = re.compile(r'(\s(?:src|href)=")([^"]+)(")')
# A file:// link into an attachments folder, as notes stored them before 0.2, wherever that folder was.
LEGACY_FILE_URI = re.compile(r"""file://[^\s"'()<>]*/attachments/([0-9a-f]{12}-[^\s"'()<>/]+)""")
STORED_NAME = re.compile(r"^[0-9a-f]{12}-")  # the random prefix every stored file name starts with


def file_uri(name):
    """The URI a note uses for the stored file `name` (a bare name or a path in the attachments folder)."""
    return FILE_PREFIX + urllib.parse.quote(os.path.basename(name))


def _bare(name):
    return name if name and name == os.path.basename(name) and name not in (".", "..") else None


def file_name(uri):
    """The stored file name a notes-file:// URI points at, or None for any other URI."""
    uri = html.unescape(uri or "")
    if not uri.startswith(FILE_PREFIX):
        return None
    return _bare(urllib.parse.unquote(uri[len(FILE_PREFIX):].split("?")[0].split("#")[0]))


def file_path(uri, attachments_dir):
    """Path of the plain stored attachment a URI points at, if it exists; else None. Also understands
    the file:// URIs of before 0.2, as long as they point into this attachments folder."""
    name = file_name(uri)
    if name is None and (uri or "").startswith("file://"):
        try:
            path = GLib.filename_from_uri(html.unescape(uri))[0]
        except GLib.Error:
            return None
        name = os.path.basename(path) if os.path.dirname(path) == attachments_dir else None
    if name is None:
        return None
    path = os.path.join(attachments_dir, name)
    return path if os.path.isfile(path) else None


def rewrite_legacy_uris(text, attachments_dir):
    """file:///.../attachments/<name> becomes notes-file://attachment/<name> for every file that is in
    this attachments folder. Links to anything else stay as they are."""
    if not text or "file://" not in text:
        return text

    def repl(m):
        name = _bare(urllib.parse.unquote(m.group(1)))
        if name and os.path.isfile(os.path.join(attachments_dir, name)):
            return file_uri(name)
        return m.group(0)

    return LEGACY_FILE_URI.sub(repl, text)


def open_copies_dir():
    """Decrypted copies of locked attachments opened in another app. In XDG_RUNTIME_DIR, which is
    kept in memory, and emptied when locked notes close."""
    return runtime_path("open")


def clear_open_copies():
    shutil.rmtree(open_copies_dir(), ignore_errors=True)


def wipe_file(path):
    """Overwrite a file before removing it, so its contents don't linger on disk."""
    try:
        size = os.path.getsize(path)
        with open(path, "r+b") as fh:
            while fh.tell() < size:
                fh.write(bytes(min(1 << 20, size - fh.tell())))
            fh.flush()
            os.fsync(fh.fileno())
    except OSError:
        traceback.print_exc()
    try:
        os.remove(path)
    except OSError as exc:  # overwritten already, so nothing readable is left behind
        print(f"Could not remove {path}: {exc}", file=sys.stderr)
