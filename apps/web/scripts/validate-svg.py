#!/usr/bin/env python3
"""Checks FLV's pattern SVGs (docs/format-validation.md).

    python scripts/validate-svg.py <folder or .svg files...>

Each file must parse with a strict XML parser (Python's expat; and
`xmllint --noout`, libxml2, where it is installed), be an SVG root in the
SVG namespace, and print at 1:1: its width and height in millimetres equal
to its viewBox, which starts at 0 0, so one user unit is one millimetre.
Every `url(#…)` it uses must point at an id it has, and no id may repeat.

Exits 1 if any file fails, after a summary of all of them.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ElementTree
from collections import Counter
from pathlib import Path

SVG = "{http://www.w3.org/2000/svg}"


def check_file(path: Path, xmllint: str | None):
    problems: list[str] = []

    try:
        root = ElementTree.parse(path).getroot()
    except ElementTree.ParseError as error:
        return f"{path.name:36} not well-formed", [f"expat: {error}"]

    if xmllint:
        run = subprocess.run([xmllint, "--noout", str(path)], capture_output=True, text=True)
        if run.returncode != 0 or run.stderr.strip():
            problems.append(f"xmllint: {run.stderr.strip() or run.returncode}")

    if root.tag != f"{SVG}svg":
        problems.append(f"root is {root.tag}, not an SVG svg element")

    width, height, box = root.get("width", ""), root.get("height", ""), root.get("viewBox", "")
    size = re.fullmatch(r"([\d.]+)mm", width), re.fullmatch(r"([\d.]+)mm", height)
    view = [float(value) for value in box.replace(",", " ").split()] if box else []
    if not all(size):
        problems.append(f"width and height not in mm: {width!r} {height!r}")
    elif len(view) != 4:
        problems.append(f"viewBox {box!r} is not four numbers")
    else:
        w, h = float(size[0].group(1)), float(size[1].group(1))
        if view[:2] != [0, 0]:
            problems.append(f"viewBox starts at {view[:2]}, not 0 0")
        if abs(view[2] - w) > 0.01 or abs(view[3] - h) > 0.01:
            problems.append(f"viewBox {view[2]} × {view[3]} but the page is {w} × {h} mm: not 1:1")

    ids = Counter(element.get("id") for element in root.iter() if element.get("id"))
    repeated = [name for name, count in ids.items() if count > 1]
    if repeated:
        problems.append(f"ids used more than once: {repeated}")
    used = {match for element in root.iter() for value in element.attrib.values() for match in re.findall(r"url\(#([^)]+)\)", value)}
    missing = used - set(ids)
    if missing:
        problems.append(f"url(#…) to missing ids: {sorted(missing)}")

    paths = sum(1 for element in root.iter(f"{SVG}path"))
    summary = f"{path.name:36} {width} × {height}  viewBox {box}  paths {paths:4}  {'OK' if not problems else f'{len(problems)} PROBLEMS'}"
    return summary, problems


def main(args: list[str]):
    files: list[Path] = []
    for arg in args:
        path = Path(arg)
        files.extend(sorted(path.glob("*.svg")) if path.is_dir() else [path])
    if not files:
        print("validate-svg: no SVG files given", file=sys.stderr)
        return 2

    xmllint = shutil.which("xmllint")
    version = subprocess.run([xmllint, "--version"], capture_output=True, text=True).stderr.splitlines()[0] if xmllint else "xmllint not installed"
    print(f"expat (Python {sys.version.split()[0]}); {version}; {len(files)} SVG files")
    failed = 0
    for path in files:
        summary, problems = check_file(path, xmllint)
        print(summary)
        for problem in problems:
            print(f"    {problem}")
        failed += bool(problems)

    print(f"{len(files) - failed} of {len(files)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
