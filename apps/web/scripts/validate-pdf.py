#!/usr/bin/env python3
"""Checks FLV's PDF spec sheets (docs/format-validation.md).

    python scripts/validate-pdf.py <folder or .pdf files...>

Three readers, each where it is available:

1. Our own structural check, plain Python: the header, the classic xref
   table (every in-use entry lands on its `N 0 obj`, the count matches the
   trailer's /Size, /Root and /Info name objects that exist), each stream's
   /Length ends at `endstream`, and `startxref` and `%%EOF` close the file.
2. qpdf's `--check`: the `qpdf` command if installed, otherwise the same
   check through pikepdf (`Pdf.check_pdf_syntax`, which follows qpdf's own
   QPDFJob::doCheck on the libqpdf pikepdf bundles). Any warning fails, and
   so does a file qpdf had to repair to open.
3. `pdftotext` (Poppler), if installed: it must read every page with
   nothing on stderr, and find the sheet's title.

Exits 1 if any file fails, after a summary of all of them.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import pikepdf
except ImportError:  # The structural check and the commands still run.
    pikepdf = None


def structure(data: bytes) -> tuple[list[str], int]:
    problems: list[str] = []
    if not re.match(rb"%PDF-1\.[0-7]\n", data):
        problems.append("no %PDF-1.x header")
    if not data.rstrip().endswith(b"%%EOF"):
        problems.append("does not end in %%EOF")
    tail = re.search(rb"startxref\s+(\d+)\s+%%EOF\s*$", data)
    if not tail:
        return [*problems, "no startxref before %%EOF"], 0
    start = int(tail.group(1))
    if data[start : start + 4] != b"xref":
        return [*problems, f"startxref {start} does not point at an xref table"], 0

    table = re.match(rb"xref\s+(\d+) (\d+)\s+", data[start:])
    if not table:
        return [*problems, "xref has no subsection header"], 0
    first, count = int(table.group(1)), int(table.group(2))
    at = start + table.end()
    entries = []
    for index in range(count):
        entry = data[at + index * 20 : at + index * 20 + 20]
        match = re.fullmatch(rb"(\d{10}) (\d{5}) ([nf])(?: \n| \r|\r\n)", entry)
        if not match:
            problems.append(f"xref entry {first + index} is not 20 bytes of `oooooooooo ggggg n`: {entry!r}")
            return problems, count
        entries.append((first + index, int(match.group(1)), int(match.group(2)), match.group(3)))
    if entries and (entries[0][0] != 0 or entries[0][3] != b"f" or entries[0][2] != 65535):
        problems.append("object 0 is not the free list head (0000000000 65535 f)")
    for number, offset, generation, kind in entries:
        if kind == b"n" and not data[offset:].startswith(f"{number} {generation} obj".encode()):
            problems.append(f"xref says object {number} is at {offset}, but {data[offset:offset + 12]!r} is there")

    trailer = re.search(rb"trailer\s*<<(.*?)>>\s*startxref", data[at + count * 20 :], re.S)
    if not trailer:
        return [*problems, "no trailer dictionary"], count
    size = re.search(rb"/Size (\d+)", trailer.group(1))
    if not size or int(size.group(1)) != first + count:
        problems.append(f"trailer /Size {size.group(1).decode() if size else None} but the xref has {first + count} entries")
    in_use = {number for number, _, _, kind in entries if kind == b"n"}
    for key in (b"Root", b"Info"):
        ref = re.search(rb"/" + key + rb" (\d+) 0 R", trailer.group(1))
        if not ref:
            if key == b"Root":
                problems.append("trailer has no /Root")
        elif int(ref.group(1)) not in in_use:
            problems.append(f"trailer /{key.decode()} names object {ref.group(1).decode()}, which is not in the xref")

    # Every stream is as long as its /Length says (direct lengths: all this writer makes).
    for match in re.finditer(rb"/Length (\d+)(?![\d ]*R).*?>>\s*stream(\r\n|\n)", data, re.S):
        begin = match.end()
        end = begin + int(match.group(1))
        if not re.match(rb"(\r\n|\n|\r)?endstream", data[end : end + 12]):
            problems.append(f"stream at {begin} does not end where its /Length {match.group(1).decode()} says")
    return problems, count


def qpdf_check(path: Path, qpdf: str | None) -> tuple[str, list[str]]:
    if qpdf:
        run = subprocess.run([qpdf, "--check", str(path)], capture_output=True, text=True)
        noise = [line for line in (run.stdout + run.stderr).splitlines() if "WARNING" in line or "ERROR" in line]
        if run.returncode != 0:
            noise.append(f"qpdf --check exited {run.returncode}")
        return "qpdf", noise
    if pikepdf:
        problems: list[str] = []
        with pikepdf.open(path) as pdf:
            problems.extend(f"opened with: {warning}" for warning in pdf.get_warnings())
            problems.extend(pdf.check_pdf_syntax())
            pages = len(pdf.pages)
        return f"qpdf (pikepdf) {pages} pages", problems
    return "qpdf not available", []


def pdftotext(path: Path, tool: str | None) -> tuple[str, list[str], str]:
    if not tool:
        return "pdftotext not installed", [], ""
    run = subprocess.run([tool, "-layout", str(path), "-"], capture_output=True)
    problems = []
    if run.returncode != 0:
        problems.append(f"pdftotext exited {run.returncode}")
    if run.stderr.strip():
        problems.append(f"pdftotext: {run.stderr.decode(errors='replace').strip()}")
    text = run.stdout.decode("utf-8", errors="replace")
    return f"pdftotext {text.count(chr(12))} pages", problems, text


def main(args: list[str]):
    files: list[Path] = []
    for arg in args:
        path = Path(arg)
        files.extend(sorted(path.glob("*.pdf")) if path.is_dir() else [path])
    if not files:
        print("validate-pdf: no PDF files given", file=sys.stderr)
        return 2

    qpdf = shutil.which("qpdf")
    text_tool = shutil.which("pdftotext")
    readers = [
        "structure (ours)",
        subprocess.run([qpdf, "--version"], capture_output=True, text=True).stdout.splitlines()[0] if qpdf else f"pikepdf {pikepdf.__version__} (libqpdf {pikepdf.__libqpdf_version__})" if pikepdf else "no qpdf",
        subprocess.run([text_tool, "-v"], capture_output=True, text=True).stderr.splitlines()[0] if text_tool else "no pdftotext",
    ]
    print(f"{'; '.join(readers)}; {len(files)} PDF files")
    failed = 0
    for path in files:
        data = path.read_bytes()
        problems, objects = structure(data)
        qpdf_name, qpdf_problems = qpdf_check(path, qpdf)
        text_name, text_problems, text = pdftotext(path, text_tool)
        problems += [f"qpdf: {problem}" for problem in qpdf_problems] + text_problems
        if text_tool and "spec sheet" not in text and "Specification" not in text:
            problems.append("pdftotext found neither the title nor the Specification heading")
        print(f"{path.name:36} {len(data):8} bytes  {objects:4} objects  {qpdf_name}  {text_name}  {'OK' if not problems else f'{len(problems)} PROBLEMS'}")
        for problem in problems[:20]:
            print(f"    {problem}")
        failed += bool(problems)

    print(f"{len(files) - failed} of {len(files)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
