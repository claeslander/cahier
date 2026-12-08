"""Fuzzing (Atheris) for the code that reads what others wrote: a plugin's plugin.json and a note's HTML
(imported, pasted or synced). Either may reject the input, but only in the way it means to: any other
exception or a hang is a bug. Run by the CI fuzz job; by hand (Cahier imports GTK, hence the system
packages):

    python3 -m venv --system-site-packages /tmp/fuzz
    /tmp/fuzz/bin/pip install --require-hashes -r tools/dev/fuzz-requirements.txt
    /tmp/fuzz/bin/python tests/fuzz/fuzz_parsers.py -max_total_time=60
"""

import json
import os
import sys

import atheris

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

with atheris.instrument_imports():
    from cahier import notetext
    from cahier.plugins.manifest import ManifestError, validate


def manifest(data):
    try:
        parsed = json.loads(data)
    except (ValueError, RecursionError):
        return  # not JSON: Cahier reports that before validating
    try:
        validate(parsed)
    except ManifestError:
        pass  # a rejected manifest, as meant


def note(text):
    lines = notetext.lines(text)
    assert all(isinstance(line.text, str) for line in lines)
    assert all(isinstance(n, int) for n in notetext.links(text))


def test_one(data):
    fdp = atheris.FuzzedDataProvider(data)
    (manifest if fdp.ConsumeBool() else note)(fdp.ConsumeUnicodeNoSurrogates(len(data)))


if __name__ == "__main__":
    atheris.Setup(sys.argv, test_one)
    atheris.Fuzz()
