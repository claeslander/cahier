"""Bridge methods for importing and exporting notes."""

import base64
import html
import mimetypes
import os
import re
import shutil
import time
import urllib.parse

from gi.repository import GLib, Gtk

from ..attachments import FILE_PREFIX, LOCKED_PREFIX, file_path


def safe_name(name, fallback):
    """A file or folder name made from a note title or folder name, valid on Linux, Windows and macOS."""
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", str(name or ""))
    name = re.sub(r"\s+", " ", name).strip(". ")
    return name or fallback


# A stored attachment in note HTML: notes-file://attachment/<name>, or a file:// URI from before 0.2.
STORED_REF = re.compile(re.escape(FILE_PREFIX) + r"""[^\s"'()<>]+|file://[^\s"'()<>]+""")


class ExportApi:
    # --------------------------------------------------- import / export

    def exportNote(self, fmt, content, suggested_name):
        safe = re.sub(r'[\\/:*?"<>|]+', "", suggested_name or "Note").strip()[:80] or "Note"
        if fmt == "pdf":
            path = self.win.choose_save_path("Export as PDF", f"{safe}.pdf")
            if path:
                self.win.print_page(path)
            return bool(path)
        ext = {"html": "html", "markdown": "md", "text": "txt"}[fmt]
        path = self.win.choose_save_path("Export Note", f"{safe}.{ext}")
        if not path:
            return False
        if fmt == "html":
            content = self._inline_attachments(content)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
        return True

    # ------------------------------------------------------ export all notes

    def chooseExportFolder(self):
        """Ask where to export every note; creates a new dated folder there. Returns its name, or None."""
        parent = self.win.choose_folder("Export All Notes")
        return self._begin_export(parent) if parent else None

    def _begin_export(self, parent):
        base = os.path.join(parent, time.strftime("Notes Export %Y-%m-%d"))
        path, n = base, 2
        while os.path.exists(path):
            path, n = f"{base} {n}", n + 1
        os.makedirs(path)
        self._export = {"dir": path, "copied": {}, "taken": set()}
        return os.path.basename(path)

    def exportWrite(self, folders, title, ext, content, mtime=None):
        """Write one note of an export: folders is its folder path (names), photos and files it shows
        are copied into the export's attachments folder and linked relatively, so the copy stands alone."""
        exp = self._export
        if exp is None:
            raise ValueError("No export in progress")
        if ext not in ("md", "html"):
            raise ValueError(f"Unknown format {ext}")
        parts = [safe_name(f, "Folder") for f in folders or []]
        folder = os.path.join(exp["dir"], *parts)
        os.makedirs(folder, exist_ok=True)
        stem = safe_name(title, "New Note")[:80].rstrip()
        name, n = f"{stem}.{ext}", 2
        while os.path.join(folder, name).lower() in exp["taken"]:
            name, n = f"{stem} {n}.{ext}", n + 1
        path = os.path.join(folder, name)
        exp["taken"].add(path.lower())
        content = self._export_attachments(content, exp, "../" * len(parts))
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
        if mtime:
            os.utime(path, (mtime, mtime))
        return os.path.relpath(path, exp["dir"])

    def _export_attachments(self, content, exp, up):
        def repl(m):
            uri = m.group(0)
            if uri not in exp["copied"]:
                src = file_path(uri, self.store.attachments_dir)
                if src is None:
                    return uri
                dest_dir = os.path.join(exp["dir"], "attachments")
                os.makedirs(dest_dir, exist_ok=True)
                name = os.path.basename(src)
                shutil.copy2(src, os.path.join(dest_dir, name))
                exp["copied"][uri] = "attachments/" + urllib.parse.quote(name)
            return up + exp["copied"][uri]

        return STORED_REF.sub(repl, content)

    def finishExport(self, show=True):
        exp, self._export = self._export, None
        if exp and show:
            try:
                Gtk.show_uri_on_window(self.win, GLib.filename_to_uri(exp["dir"]), Gtk.get_current_event_time())
            except GLib.Error as exc:
                self.log("could not show export", exc)

    def importFiles(self):
        paths = self.win.choose_open_paths("Import to Notes")
        out = []
        for path in paths:
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    text = fh.read()
            except OSError as exc:
                self.log("import failed", path, exc)
                continue
            out.append({
                "name": os.path.splitext(os.path.basename(path))[0],
                "ext": os.path.splitext(path)[1].lower().lstrip("."),
                "text": text,
                "mtime": os.path.getmtime(path),
            })
        return out

    def _inline_attachments(self, content):
        def repl(m):
            uri = html.unescape(m.group(2))
            try:
                if uri.startswith(LOCKED_PREFIX):
                    path = self._plain_name(self._locked_file(uri) or "")
                    data = base64.b64encode(self.read_locked(uri)).decode()
                else:
                    path = file_path(uri, self.store.attachments_dir)
                    if path is None:
                        return m.group(0)
                    with open(path, "rb") as fh:
                        data = base64.b64encode(fh.read()).decode()
            except (OSError, ValueError, PermissionError):
                return m.group(0)
            mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
            return f'{m.group(1)}"data:{mime};base64,{data}"'

        return re.sub(r'(<(?:img|audio)[^>]*?\ssrc=)"([^"]+)"', repl, content)
