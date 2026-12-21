"""Keeps personal secrets (the iCloud password, the Apple ID, session tokens) out of git.

Two kinds of checks, run by the git hooks in .githooks before every commit and push:

* General ones, the same for everyone: no notes database (which holds the version history too), cookie
  store, iCloud session or other app data file, nothing that starts like a SQLite database, no encrypted
  locked note, version or attachment, no Apple session cookie with its value, no private key.
* Personal ones: the secrets of this computer's user. They are never written down. Only a short,
  keyed fingerprint of each one is kept, outside the repository (in ~/.config/cahier,
  readable only by the user). It finds a secret inside any text or file, but it is too short to tell
  someone who gets hold of it what the secret was. `secret_guard.py add` adds one.

Every check fails closed: if something can't be read or checked, the commit or push is refused.

Usage (from the repository root):
  python3 tools/secret_guard.py add              ask for a secret (hidden) and guard it
  python3 tools/secret_guard.py staged           check what is about to be committed
  python3 tools/secret_guard.py message FILE     check a commit message
  python3 tools/secret_guard.py push             check what a push sends (pre-push input)
  python3 tools/secret_guard.py pending          check what a commit or push could pick up now
  python3 tools/secret_guard.py all              check every commit there is
"""

import fnmatch
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys

_CONFIG = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")


def _guard_file():
    """~/.config/cahier/secret-guard.json; the fingerprints of before the rename stay where they were."""
    new = os.path.join(_CONFIG, "cahier", "secret-guard.json")
    old = os.path.join(_CONFIG, "debian-notes", "secret-guard.json")
    return old if not os.path.exists(new) and os.path.exists(old) else new


GUARD_FILE = _guard_file()
TAG_BYTES = 4  # 32 bits: rare false alarms, and far too little to recover a secret from
MIN_LEN = 6
ZERO = "0" * 40

# App data that never belongs in the repository, whatever .gitignore says.
FORBIDDEN_PATHS = [
    "*.db", "*.db-journal", "*.db-wal", "*.db-shm", "*.sqlite", "*.sqlite-*", "*.sqlite3",
    "*cookies*", "session.json", "*/session.json", "icloud-web/*", "*/icloud-web/*",
    "icloud-cache.json", "*/icloud-cache.json", "icloud-import-log.json", "*/icloud-import-log.json",
    "icloud-assets.json", "*/icloud-assets.json", "mediakeys/*", "*/mediakeys/*",
    "attachments/*", "*/attachments/*", "storage/*", "*/storage/*", "*.keyring", "*.env", ".env",
    "secret-guard.json", "*/secret-guard.json", "webkit/*", "*/webkit/*", "*.locked",
]
GUARD_SHAPE = re.compile(rb'"key"\s*:\s*"[0-9a-f]{64}"\s*,\s*"entries"')
CONTENT_RULES = [
    (re.compile(rb"SQLite format 3\x00"), "a SQLite database (notes or cookies)"),
    (re.compile(rb"X-APPLE-(?:WEBAUTH|DS-WEB-SESSION)[A-Z-]*[\"']?\s*[=:]\s*[\"']?[A-Za-z0-9+/%_.-]{20,}"),
     "an Apple session cookie with its value"),
    (re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "a private key"),
    # Locked notes and their versions, encrypted (crypto.py): safe to read without the password, but
    # still nobody else's business, and never something the code needs.
    (re.compile(rb'\{"v": ?\d+, ?"n": ?"[A-Za-z0-9+/]{20,}=*", ?"c": ?"'), "an encrypted locked note or version"),
    (re.compile(rb"DNLOCK1\x00"), "an encrypted photo or file of a locked note"),
]


# ------------------------------------------------------------------ fingerprints


def _load():
    try:
        with open(GUARD_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        bytes.fromhex(data["key"])
        return data
    except FileNotFoundError:
        return {"key": None, "entries": []}


def _write(data):
    os.makedirs(os.path.dirname(GUARD_FILE), mode=0o700, exist_ok=True)
    tmp = GUARD_FILE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh)
    os.replace(tmp, GUARD_FILE)


def _tag(key, data):
    # A fast keyed hash on purpose, not a slow password hash (scrypt, Argon2): find_personal() hashes every
    # window of every file in a commit, which a slow hash would turn into minutes. The key and the tags stay
    # in your own ~/.config (mode 600), never in a repository; without the key a tag says nothing, and with
    # it a 32-bit tag only confirms a guess, never yields the secret. (Code scanning reports this line as
    # weak password hashing for that reason.)
    return hashlib.blake2b(data, key=key, digest_size=TAG_BYTES).hexdigest()


def _forms(secret):
    """The ways a secret can end up in a file: as is, and as JSON, HTML or a URL would write it."""
    forms = {secret, json.dumps(secret)[1:-1]}
    forms.add(secret.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))
    from urllib.parse import quote
    forms.add(quote(secret, safe=""))
    forms.add(secret.lower())
    return {f.encode("utf-8") for f in forms if len(f) >= MIN_LEN}


def add(secret):
    """Guard a secret: only a 32-bit keyed fingerprint per form is stored. Returns False when too short."""
    if not secret or len(secret) < MIN_LEN:
        return False
    data = _load()
    if not data.get("key"):
        data["key"] = secrets.token_hex(32)
    key = bytes.fromhex(data["key"])
    have = {(e["len"], e["tag"]) for e in data["entries"]}
    for form in _forms(secret):
        entry = (len(form), _tag(key, form))
        if entry not in have:
            data["entries"].append({"len": entry[0], "tag": entry[1]})
            have.add(entry)
    _write(data)
    return True


def find_personal(blob, data=None):
    """Whether a guarded secret occurs anywhere in blob (bytes). Case-insensitive."""
    data = data or _load()
    if not data.get("key") or not data["entries"]:
        return False
    key = bytes.fromhex(data["key"])
    tags = {}
    for e in data["entries"]:
        tags.setdefault(e["len"], set()).add(e["tag"])
    for variant in {blob, blob.lower()}:
        for n, wanted in tags.items():
            for i in range(0, len(variant) - n + 1):
                if _tag(key, variant[i:i + n]) in wanted:
                    return True
    return False


# ------------------------------------------------------------------ checks


def check_blob(path, blob, data):
    problems = []
    low = (path or "").lower()
    name = os.path.basename(low)
    if path and any(fnmatch.fnmatch(low, p) or fnmatch.fnmatch(name, p) for p in FORBIDDEN_PATHS):
        problems.append(f"{path}: app data or a session file, never commit it")
    for rule, what in CONTENT_RULES:
        if rule.search(blob):
            problems.append(f"{path or 'commit message'}: contains {what}")
    # The fingerprint file itself, under any name or pasted elsewhere: its key, or its shape.
    key = (data.get("key") or "").encode()
    if (key and key in blob) or GUARD_SHAPE.search(blob):
        problems.append(f"{path or 'commit message'}: contains the secret guard's own fingerprints")
    if find_personal(blob, data):
        problems.append(f"{path or 'commit message'}: contains one of your own secrets (password or Apple ID)")
    return problems


def _git(*args, input=None):
    return subprocess.run(["git", *args], check=True, capture_output=True, input=input).stdout


def check_staged():
    data = _load()
    problems = []
    for path in _git("diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z").decode().split("\0"):
        if path:
            problems += check_blob(path, _git("show", f":{path}"), data)
    return problems


def check_commits(revs):
    """Every commit message and every file version that these git rev-list arguments reach: for a push,
    exactly the objects that would be sent."""
    data = _load()
    problems = []
    for c in _git("rev-list", *revs).decode().split():
        msg = _git("log", "-1", "--format=%an%n%ae%n%cn%n%ce%n%B", c)
        problems += [f"commit {c[:8]} message or author: {p.split(': ', 1)[1]}"
                     for p in check_blob(None, msg, data)]
    seen = set()
    for line in _git("rev-list", "--objects", *revs).decode().splitlines():
        sha, _, path = line.partition(" ")
        if not path or sha in seen or _git("cat-file", "-t", sha).strip() != b"blob":
            continue
        seen.add(sha)
        problems += [f"{p}" for p in check_blob(path, _git("cat-file", "blob", sha), data)]
    return problems


def check_pending():
    """Everything a commit could pick up right now: staged files, and tracked files as they are on disk
    (git commit -a), new files that aren't ignored (git add -A), plus every commit not yet on a remote."""
    data = _load()
    problems = check_staged()
    out = _git("ls-files", "-z", "--modified", "--others", "--exclude-standard").decode().split("\0")
    root = _git("rev-parse", "--show-toplevel").decode().strip()
    for path in filter(None, out):
        full = os.path.join(root, path)
        if os.path.isfile(full):
            with open(full, "rb") as fh:
                problems += check_blob(path, fh.read(), data)
    return problems + check_commits(["--branches", "--not", "--remotes"])


def check_push(stdin_text):
    problems = []
    for line in stdin_text.splitlines():
        parts = line.split()
        if len(parts) != 4:
            continue
        _local_ref, local_sha, _remote_ref, remote_sha = parts
        if local_sha == ZERO:
            continue  # deleting a branch sends nothing
        revs = [local_sha, "--not", "--remotes"] if remote_sha == ZERO else [local_sha, f"^{remote_sha}"]
        try:
            _git("cat-file", "-e", remote_sha) if remote_sha != ZERO else None
        except subprocess.CalledProcessError:
            revs = [local_sha]  # unknown remote state: check everything that would go
        problems += check_commits(revs)
    return problems


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "add":
        import getpass
        secret = getpass.getpass("Secret to keep out of git (not shown): ")
        print("Guarded." if add(secret) else f"Not added: use at least {MIN_LEN} characters.")
        return 0
    if cmd == "staged":
        problems = check_staged()
    elif cmd == "message":
        with open(argv[2], "rb") as fh:
            problems = check_blob(None, fh.read(), _load())
    elif cmd == "push":
        problems = check_push(sys.stdin.read())
    elif cmd == "pending":
        problems = check_pending()
    elif cmd == "all":
        problems = check_commits(["--all"])
    else:
        print(__doc__)
        return 2
    if problems:
        print("Refused by the secret guard (tools/secret_guard.py):", file=sys.stderr)
        for p in sorted(set(problems)):
            print("  " + p, file=sys.stderr)
        print("Nothing was committed or pushed. Remove it and try again.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Exception as exc:  # boundary: fail closed: a guard that can't check must not let anything through
        print(f"Secret guard could not check ({exc.__class__.__name__}: {exc}); refusing to be safe.",
              file=sys.stderr)
        sys.exit(1)
