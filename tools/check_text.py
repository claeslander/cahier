#!/usr/bin/env python3
"""The project's writing rules, checked instead of only written down:

  * no em dash (U+2014) anywhere: use a comma, colon, parentheses or a hyphen;
  * no lines crediting a tool instead of a person ("Co-Authored-By" or "Generated with" naming a code
    generator) in files or commit messages.

    python3 tools/check_text.py              every file in the repository (tracked, and new unignored ones)
    python3 tools/check_text.py --message F  a commit message (the commit-msg hook)
"""

import os
import re
import subprocess
import sys

EM_DASH = chr(0x2014)
# Built from parts, so this file doesn't match itself.
ATTRIBUTION = re.compile(
    "co-" + r"authored-by:[^\n]*(" + "|".join(["cla" + "ude", "anthro" + "pic", "chat" + "gpt", "open" + "ai", "copi" + "lot",
                                         "gemi" + "ni", r"\bai\b", "noreply@anthro" + "pic"]) + ")"
    r"|generated (with|by) \[?(" + "|".join(["cla" + "ude", "chat" + "gpt", "copi" + "lot", "gemi" + "ni", r"\bai\b"]) + ")",
    re.IGNORECASE)
SKIP = ("src/cahier/web/vendor/", "src/cahier/dictionaries/", "tools/dev/package-lock.json")
TEXT_EXT = {".py", ".js", ".mjs", ".css", ".html", ".md", ".json", ".xml", ".desktop", ".sh", ".txt", ".sql",
            ".svg", ".build", ".options", ".yml", ".yaml", ".toml", ".ts", ""}


def problems(text):
    out = []
    for no, line in enumerate(text.splitlines(), 1):
        if EM_DASH in line:
            out.append((no, "an em dash: use a comma, colon, parentheses or a hyphen"))
        if ATTRIBUTION.search(line):
            out.append((no, "a line crediting a tool: leave it out"))
    return out


def repo_files(root):
    names = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root,
                           capture_output=True, check=True).stdout.decode().split("\0")
    return [n for n in names if n and not n.startswith(SKIP) and os.path.splitext(n)[1] in TEXT_EXT
            and os.path.isfile(os.path.join(root, n))]


def main(argv):
    root = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=True).stdout.strip()
    found = []
    if len(argv) == 2 and argv[0] == "--message":
        with open(argv[1], encoding="utf-8") as fh:
            text = "\n".join(l for l in fh.read().splitlines() if not l.startswith("#"))
        found = [("commit message", no, why) for no, why in problems(text)]
    else:
        for name in repo_files(root):
            try:
                with open(os.path.join(root, name), encoding="utf-8") as fh:
                    text = fh.read()
            except UnicodeDecodeError:
                continue
            found += [(name, no, why) for no, why in problems(text)]
    for name, no, why in found:
        print(f"{name}:{no}: {why}", file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
