"""Bridge methods for photos and files in notes."""

import base64
import mimetypes
import os
import re
import shutil
import uuid

from gi.repository import Gdk, GdkPixbuf, Gio, GLib, Gtk

from ..attachments import LOCKED_PREFIX, file_path, file_uri, open_copies_dir


class FilesApi:
    # ---------------------------------------------------------- attachments

    def _attachment_path(self, name):
        base = os.path.basename(name or "attachment")
        base = re.sub(r"[^\w.\- ]+", "_", base).strip() or "attachment"
        return os.path.join(self.store.attachments_dir, f"{uuid.uuid4().hex[:12]}-{base}")

    def saveAttachment(self, name, data_b64, note_id=None):
        """note_id: the note it goes into. Attachments of a locked note are stored encrypted."""
        data = base64.b64decode(data_b64)
        if self._locked_note(note_id):
            return {"uri": self._write_locked(os.path.basename(name or "attachment"), data), "size": len(data)}
        path = self._attachment_path(name)
        with open(path, "wb") as fh:
            fh.write(data)
        return {"uri": file_uri(path), "size": os.path.getsize(path)}

    def copyAttachment(self, uri, note_id=None):
        """Copy a file dropped from the file manager (WebKitGTK hands the page only its file:// URI)."""
        src = GLib.filename_from_uri(uri)[0]
        if not os.path.isfile(src):
            raise ValueError(f"not a file: {src}")
        name = os.path.basename(src)
        mime = mimetypes.guess_type(name)[0] or ""
        if self._locked_note(note_id):
            with open(src, "rb") as fh:
                data = fh.read()
            return {"name": name, "type": mime, "uri": self._write_locked(name, data), "size": len(data)}
        path = self._attachment_path(name)
        shutil.copyfile(src, path)
        return {"name": name, "type": mime, "uri": file_uri(path), "size": os.path.getsize(path)}

    def chooseAttachments(self, images_only=False, note_id=None):
        paths = self.win.choose_open_paths("Add Photos" if images_only else "Attach File", "_Add",
                                           "image" if images_only else None)
        out = []
        for path in paths:
            try:
                out.append(self.copyAttachment(GLib.filename_to_uri(path), note_id))
            except (OSError, ValueError) as exc:
                self.log("attach failed", path, exc)
        return out

    def copyImage(self, uri):
        """Put a photo on the clipboard as an image, so other apps can paste it."""
        stored = file_path(uri, self.store.attachments_dir)
        if uri.startswith(LOCKED_PREFIX):
            data = self.read_locked(uri)
        elif stored:
            with open(stored, "rb") as fh:
                data = fh.read()
        else:
            data = Gio.File.new_for_uri(uri).load_contents(None)[1]
        loader = GdkPixbuf.PixbufLoader()
        loader.write(data)
        loader.close()
        Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).set_image(loader.get_pixbuf())

    def openExternal(self, uri):
        if uri.startswith(LOCKED_PREFIX):
            # Other apps can't read the encrypted file: they get a decrypted copy kept in memory.
            data = self.read_locked(uri)
            folder = os.path.join(open_copies_dir(), uuid.uuid4().hex[:8])
            os.makedirs(folder, mode=0o700)
            os.chmod(open_copies_dir(), 0o700)
            path = os.path.join(folder, self._plain_name(self._locked_file(uri).rsplit("/", 1)[1]))
            with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as fh:
                fh.write(data)
            uri = GLib.filename_to_uri(path)
        elif file_path(uri, self.store.attachments_dir):
            uri = GLib.filename_to_uri(file_path(uri, self.store.attachments_dir))
        elif not re.match(r"^(https?|mailto|file|tel):", uri, re.I):
            uri = "https://" + uri
        Gtk.show_uri_on_window(self.win, uri, Gtk.get_current_event_time())
