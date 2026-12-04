#!/usr/bin/env python3
"""Counts the code-health problems described in docs/DEVELOPING.md ("Code health"), so they can only go down.

    tools/code_health.py              the counts, with the worst places
    tools/code_health.py --check      fail if a count is above the baseline (tools/check runs this)
    tools/code_health.py --update     write the current counts as the new baseline (after improving)

The baseline is tools/dev/code-health-baseline.json. Counts are heuristics: they find candidates for a
person to look at, and a deliberate exception carries a comment saying why.
"""

import ast
import collections
import hashlib
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BASELINE = os.path.join(ROOT, "tools", "dev", "code-health-baseline.json")
PY_DIRS = ["src/cahier", "tools", "bin", "plugins"]
JS_DIRS = ["src/cahier/web/js", "plugins"]
SKIP = ("vendor", "node_modules", "__pycache__", "dictionaries")
LONG_FILE = 700          # lines
LONG_FUNCTION = 80       # lines
DUP_WINDOW = 6           # identical normalised lines that count as a duplicated block

ESCAPED = re.compile(r"^\$\{\s*(N\.esc|esc|N\.icon|highlight|N\.date\.|Number|String\(\s*\w+\.length|\w+\.length|\d)")
HISTORY = re.compile(r"\b(used to|for now|temporar\w*|hack|workaround|prototype|legacy|old version)\b", re.I)


def files(dirs, ext):
    for d in dirs:
        for root, subdirs, names in os.walk(os.path.join(ROOT, d)):
            subdirs[:] = [s for s in subdirs if s not in SKIP]
            for name in names:
                path = os.path.join(root, name)
                if name.endswith(ext) or (ext == ".py" and d == "bin" and "." not in name):
                    yield path


def rel(path):
    return os.path.relpath(path, ROOT)


def python_findings():
    found = collections.defaultdict(list)
    for path in files(PY_DIRS, ".py"):
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        try:
            tree = ast.parse(text)
        except SyntaxError:
            continue
        lines = text.splitlines()
        if len(lines) > LONG_FILE:
            found["long files"].append(f"{rel(path)} ({len(lines)} lines)")
        for node in ast.walk(tree):
            if isinstance(node, ast.ExceptHandler):
                broad = node.type is None or (isinstance(node.type, ast.Name) and node.type.id in ("Exception", "BaseException"))
                where = f"{rel(path)}:{node.lineno}"
                line = lines[node.lineno - 1]
                if "boundary:" in line or "reviewed:" in line:  # a deliberate handler says why
                    continue
                reraises = bool(node.body) and isinstance(node.body[-1], ast.Raise)
                if broad and not reraises:
                    found["broad exception handlers"].append(where)
                if all(isinstance(b, ast.Pass) for b in node.body):
                    found["handlers that do nothing"].append(where)
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                length = (node.end_lineno or node.lineno) - node.lineno + 1
                if length > LONG_FUNCTION:
                    found["long functions"].append(f"{rel(path)}:{node.lineno} {node.name} ({length} lines)")
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "getattr" \
                    and len(node.args) == 3 and isinstance(node.args[0], ast.Name) and node.args[0].id == "self":
                found["getattr on self with a default"].append(f"{rel(path)}:{node.lineno}")
        for no, line in enumerate(lines, 1):
            comment = line.split("#", 1)[1] if "#" in line else ""
            if comment and HISTORY.search(comment):
                found["history in comments"].append(f"{rel(path)}:{no}")
    return found


def js_findings():
    found = collections.defaultdict(list)
    for path in files(JS_DIRS, ".js"):
        with open(path, encoding="utf-8") as fh:
            lines = fh.read().splitlines()
        if len(lines) > LONG_FILE:
            found["long files"].append(f"{rel(path)} ({len(lines)} lines)")
        for no, line in enumerate(lines, 1):
            where = f"{rel(path)}:{no}"
            if "reviewed:" in line:  # a deliberate exception says why
                continue
            if re.search(r"\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*\{\s*\}\s*\)|catch\s*\(\s*\w*\s*\)\s*\{\s*(/\*[^*]*\*/\s*)?\}", line):
                found["handlers that do nothing"].append(where)
            if re.search(r"setTimeout\([^;]*,\s*[1-9]\d*\s*\)", line):
                found["timers with a guessed delay"].append(where)
            if "innerHTML" in line and "${" in line and "html-safe:" not in line:  # reviewed lines say why
                for m in re.finditer(r"\$\{[^}]*\}?", line):
                    if not ESCAPED.match(m.group(0)):
                        found["HTML built from unescaped values"].append(where)
                        break
            comment = line.split("//", 1)[1] if "//" in line and "://" not in line.split("//", 1)[0][-1:] else ""
            if comment and HISTORY.search(comment):
                found["history in comments"].append(where)
    return found


def duplicates():
    """Blocks of DUP_WINDOW identical lines (whitespace and comments ignored) in more than one place."""
    seen = collections.defaultdict(list)
    for path in list(files(PY_DIRS, ".py")) + list(files(JS_DIRS, ".js")):
        with open(path, encoding="utf-8") as fh:
            raw = fh.read().splitlines()
        norm = [(i + 1, re.sub(r"\s+", " ", l.split("//")[0].split("#")[0]).strip()) for i, l in enumerate(raw)]
        norm = [(i, l) for i, l in norm if len(l) > 3 and l not in ("}", "});", "]", "})", ")")]
        for k in range(len(norm) - DUP_WINDOW + 1):
            block = "\n".join(l for _, l in norm[k:k + DUP_WINDOW])
            seen[hashlib.sha1(block.encode()).hexdigest()].append(f"{rel(path)}:{norm[k][0]}")
    places = [v for v in seen.values() if len(v) > 1]
    return [" and ".join(v[:3]) for v in places]


def measure():
    found = collections.defaultdict(list)
    for part in (python_findings(), js_findings()):
        for k, v in part.items():
            found[k] += v
    found["duplicated blocks"] = duplicates()
    return found


def main(argv):
    found = measure()
    counts = {k: len(v) for k, v in sorted(found.items())}
    if "--update" in argv:
        with open(BASELINE, "w", encoding="utf-8") as fh:
            json.dump(counts, fh, indent=2, sort_keys=True)
            fh.write("\n")
        print(f"Baseline written: {sum(counts.values())} findings")
        return 0
    if "--check" in argv:
        with open(BASELINE, encoding="utf-8") as fh:
            base = json.load(fh)
        worse = {k: (base.get(k, 0), v) for k, v in counts.items() if v > base.get(k, 0)}
        better = {k: (base[k], counts.get(k, 0)) for k in base if counts.get(k, 0) < base[k]}
        for k, (was, now) in worse.items():
            print(f"{k}: {now}, more than the baseline's {was}. New ones:", file=sys.stderr)
            for item in found[k][-(now - was):]:
                print(f"  {item}", file=sys.stderr)
        if better and not worse:
            print("Fewer findings than the baseline: lower it with tools/code_health.py --update")
        return 1 if worse else 0
    for k, items in sorted(found.items(), key=lambda kv: -len(kv[1])):
        print(f"{len(items):4}  {k}")
        for item in items[:8]:
            print(f"        {item}")
        if len(items) > 8:
            print(f"        ... and {len(items) - 8} more")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
