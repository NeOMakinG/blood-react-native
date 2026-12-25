#!/usr/bin/env python3
"""Prints the sizes of the apps that build-android.sh and build-ios.sh made.
usage: measure.py android|ios TREE      (ios needs Xcode's size and nm)"""
import re, subprocess, sys, zipfile
from collections import defaultdict
from pathlib import Path

VARIANTS = ["a-base", "a-nitr", "a-bld7", "a-bldb", "a-cpp7", "a-crab"]
NATIVE = {"a-bld7": "libbhello", "a-bldb": "libbhello", "a-cpp7": "libCppHello", "a-crab": "libcrabyhello-prebuilt"}


def android(tree):
    apps = {}
    for v in VARIANTS:
        with zipfile.ZipFile(tree / f"{v}.apk") as z:
            apps[v] = {i.filename.split("/")[-1]: (i.file_size, i.compress_size, i.CRC) for i in z.infolist() if i.filename.startswith("lib/")}
            assert all(i.filename.startswith("lib/arm64-v8a/") for i in z.infolist() if i.filename.startswith("lib/"))
    base = apps["a-base"]
    for v in VARIANTS:
        libs = apps[v]
        new = {n: s for n, s in libs.items() if n not in base}
        total = lambda k: sum(s[k] for s in libs.values()) - sum(s[k] for s in base.values())
        changed = {n: (s[0] - base[n][0], s[1] - base[n][1]) for n, s in libs.items() if n in base and s[2] != base[n][2]}
        print(f"{v}: apk {(tree / f'{v}.apk').stat().st_size}; all libs minus a-base: {total(0)} ({total(1)} compressed)")
        for n, s in sorted(new.items()):
            print(f"    new      {n:<24} {s[0]:>8} ({s[1]} compressed)")
        for n, s in sorted(changed.items()):
            print(f"    changed  {n:<24} {s[0]:>+8} ({s[1]:+} compressed)")


def linkmap(path):
    files, sizes, section = {}, defaultdict(int), ""
    for line in path.read_text(errors="replace").splitlines():
        if line.startswith("# ") and line.endswith(":"):  # not the "# Address  Size ..." column titles
            section = line
        elif section.startswith("# Object files") and (m := re.match(r"\[\s*(\d+)\] (.*)", line)):
            files[m[1]] = m[2]
        elif section.startswith("# Symbols") and (m := re.match(r"0x[0-9A-Fa-f]+\t0x([0-9A-Fa-f]+)\t\[\s*(\d+)\]", line)):
            sizes[files[m[2]]] += int(m[1], 16)
    groups = defaultdict(int)
    for name, size in sizes.items():
        lib = re.search(r"([^/]+)\.a[(\[]", name) or re.search(r"([^/]+)\.framework", name)
        groups[lib[1] if lib else "other"] += size
    return groups


def ios(tree):
    before = {}
    for v in VARIANTS:
        app = tree / f"{v}.xcarchive/Products/Applications/BloodRNExample.app"
        exe = app / "BloodRNExample"
        out = lambda *c: subprocess.run(c, check=True, capture_output=True, text=True).stdout
        libs = linkmap(tree / f"{v}.linkmap.txt")
        assert {n for n in libs if n in NATIVE.values()} == ({NATIVE[v]} if v in NATIVE else set()), f"{v}: wrong modules linked"
        sections = sum(int(m[1]) for m in re.finditer(r"^\tSection [^:]+: (\d+)(.*)$", out("size", "-m", str(exe)), re.M) if "zero" not in m[2])
        symbols = len(out("nm", str(exe)).splitlines())
        frameworks = sum(f.stat().st_size for f in (app / "Frameworks").rglob("*") if f.is_file())
        before[v] = (exe.stat().st_size, sections)
        ref = "a-base" if v in ("a-base", "a-nitr", "a-crab") else "a-nitr"
        print(f"{v}: executable {exe.stat().st_size} (minus {ref}: {before[v][0] - before[ref][0]:+}); "
              f"sections {sections} ({sections - before[ref][1]:+}); nm symbols {symbols}; Frameworks {frameworks}")
        for lib, size in sorted(libs.items(), key=lambda x: -x[1]):
            if re.search("hello|nitro", lib, re.I):
                print(f"    link map  {lib:<24} {size:>8}")


{"android": android, "ios": ios}[sys.argv[1]](Path(sys.argv[2]))
