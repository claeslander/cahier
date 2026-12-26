#!/usr/bin/env python3
"""Run the page tests: each tests/page/*.test.js runs inside the real app (real WebKit, real bridge,
real plugins), on a fresh data folder made here. Results come back as "TESTRESULT {json}" lines.

    python3 tests/page/run.py                     all page tests
    python3 tests/page/run.py tests/page/x.test.js one file

On a desktop the app runs on an invisible screen when xvfb is installed (tools/hidden); without it, or
with --show, its window opens and closes for a moment. On a server, run this under xvfb-run. Without a display it fails, unless --skip-without-display is given (for package builds).
"""

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))

TIMEOUT = 120


def make_data(folder):
    """A data folder with a few notes and the example plugins (plus the sandbox probe), all turned on."""
    import cahier  # noqa: F401  (fixes the GTK versions)
    from cahier.store import Store
    st = Store(folder)
    try:
        st.create_note(st.default_folder_id(), title="First note", plain="First note\nOne two three four five.",
                       body="<h1>First note</h1><div>One two three four five.</div>")
        st.create_note(st.default_folder_id(), title="Table note", plain="Table note\nA B",
                       body='<h1>Table note</h1><table class="nt-table"><tbody><tr><td>A</td><td>B</td></tr>'
                            "</tbody></table><div><br></div>")
        examples = os.path.join(ROOT, "examples", "plugins")
        st.set_setting("plugins.devFolders", [os.path.join(ROOT, "tests", "plugins", d) for d in ("probe", "reader")] +
                       [os.path.join(examples, d) for d in sorted(os.listdir(examples))])
        st.set_setting("icloudEnabled", False)
        builtin = os.path.join(ROOT, "plugins")
        st.set_setting("plugins.enabled", {json.load(open(os.path.join(builtin, d, "plugin.json")))["id"]: True
                                           for d in os.listdir(builtin)})
    finally:
        st.close()


MARKER = "GEHEIMWOORD"  # what the privacy tests write in locked notes only


def leaks(folder, output):
    """Where the secret of a locked note can be read after the app quit: a file, or what the app printed."""
    found = []
    for base, _dirs, names in os.walk(folder):
        for name in names:
            with open(os.path.join(base, name), "rb") as fh:
                content = fh.read()
            if any(MARKER.encode(coding) in content for coding in ("utf-8", "utf-16-le")):
                found.append(os.path.relpath(os.path.join(base, name), folder))
    lines = [l for l in output.splitlines() if "TESTRESULT " not in l and " BAD [" not in l]
    return found + (["the app's output"] if any(MARKER in l for l in lines) else [])


def run_file(path, verbose=False):
    """Returns (passed, failed, messages)."""
    with tempfile.TemporaryDirectory(prefix="cahier-page-test-") as tmp:
        data = os.path.join(tmp, "data")
        make_data(data)
        env = dict(os.environ, CAHIER_DATA_DIR=data, CAHIER_TEST=os.path.abspath(path), CAHIER_THEME="light",
                   CAHIER_FIXTURES=os.path.join(ROOT, "tests", "fixtures"))
        start = time.time()
        try:
            proc = subprocess.run([sys.executable, os.path.join(ROOT, "bin", "cahier")], env=env, cwd=tmp,
                                  capture_output=True, text=True, timeout=TIMEOUT)
            output = proc.stdout + proc.stderr
        except subprocess.TimeoutExpired as exc:  # its output arrives as bytes, whatever text= says
            text = lambda b: b.decode(errors="replace") if isinstance(b, bytes) else (b or "")
            output = text(exc.stdout) + text(exc.stderr) + f"\n(timed out after {TIMEOUT} s)"
        leaked = leaks(tmp, output)
    results, done = [], None
    for line in output.splitlines():
        if "TESTRESULT " in line:
            obj = json.loads(line.split("TESTRESULT ", 1)[1])
            if obj.get("done"):
                done = obj
            else:
                results.append(obj)
    name = os.path.basename(path)
    messages = []
    for r in results:
        mark = "ok  " if r["ok"] else "FAIL"
        messages.append(f"  {mark} {name}: {r['name']}" + ("" if r["ok"] else f"\n       {r['error'].splitlines()[0]}"))
    for place in leaked:
        messages.append(f"  FAIL {name}: the text of a locked note can be read in {place}")
    if done is None:
        tail = "\n".join(l for l in output.splitlines() if "gfx" not in l and "LLVM" not in l)[-2000:]
        messages.append(f"  FAIL {name}: the tests did not finish ({time.time() - start:.0f} s). Output:\n{tail}")
    failed = sum(1 for r in results if not r["ok"]) + (1 if done is None else 0) + len(leaked)
    if verbose:
        messages.append("\n".join(l for l in output.splitlines() if "gfx" not in l and "LLVM" not in l))
    return sum(1 for r in results if r["ok"]), failed, messages


def run_side_by_side(files, verbose):
    """Each file in an app on an invisible screen of its own, a few at the same time."""
    def one(path):
        cmd = [os.path.join(ROOT, "tools", "hidden"), sys.executable, os.path.abspath(__file__), "--show", path]
        return subprocess.run(cmd + (["--verbose"] if verbose else []), capture_output=True, text=True)

    passed = failed = 0
    with ThreadPoolExecutor(max(1, min(6, (os.cpu_count() or 2) // 2))) as pool:
        for path, proc in zip(files, pool.map(one, files), strict=True):
            total = re.search(r"^Page tests: (\d+) passed, (\d+) failed$", proc.stdout, re.M)
            print(proc.stdout[:total.start()].rstrip() if total else
                  f"  FAIL {os.path.basename(path)}: did not run\n{proc.stdout}{proc.stderr}", flush=True)
            passed += int(total.group(1)) if total else 0
            failed += int(total.group(2)) if total else 1
    print(f"Page tests: {passed} passed, {failed} failed")
    return 1 if failed else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("files", nargs="*")
    ap.add_argument("--skip-without-display", action="store_true")
    ap.add_argument("--show", action="store_true", help="show the app's windows on your own screen")
    ap.add_argument("--verbose", action="store_true", help="print the app's whole output")
    args = ap.parse_args()
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        if args.skip_without_display:
            print("Page tests skipped: no display.")
            return 0
        print("Page tests need a display. On a server: xvfb-run -a python3 tests/page/run.py", file=sys.stderr)
        return 2
    files = args.files or sorted(glob.glob(os.path.join(ROOT, "tests", "page", "*.test.js")))
    if not args.show:
        if shutil.which("xvfb-run"):
            if len(files) > 1:
                return run_side_by_side(files, args.verbose)
            hidden = os.path.join(ROOT, "tools", "hidden")
            os.execv(hidden, [hidden, sys.executable, os.path.abspath(__file__), "--show", *sys.argv[1:]])
        print("The app's windows will appear on your screen; to hide them: sudo apt install xvfb", file=sys.stderr)
    passed = failed = 0
    for f in files:
        p, fl, messages = run_file(f, args.verbose)
        passed, failed = passed + p, failed + fl
        print("\n".join(messages), flush=True)
    print(f"Page tests: {passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
