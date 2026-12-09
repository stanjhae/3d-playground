#!/usr/bin/env python3
"""Checks FLV's pattern DXFs with ezdxf, the reference open-source DXF
library (MIT), and against the AAMA/ASTM D6673 layout the export promises
(docs/grading.md, docs/format-validation.md).

    python scripts/validate-dxf.py <folder or .dxf files...>

The files come from `src/lib/export/format-samples.test.ts` with
FLV_FORMAT_SAMPLES set. Each file is read twice: by `ezdxf.recover`, the
forgiving reader for damaged files, whose auditor must report no errors and
no fixes, and by the strict `ezdxf.readfile`, then audited again. Then the
layout:

- the header says millimetres ($INSUNITS 4, $MEASUREMENT 1), version R12;
- every block is placed (an INSERT in the model space) and every INSERT
  names a block;
- every layer an entity is on is in the LAYER table;
- every block's layer 1 TEXT has `Piece Name:` and `Size:`, and the size is
  the one the block's name ends with in a graded file;
- the style text outside the blocks has `Sample Size:` and `Units: METRIC`,
  and a graded file's `Size List:` names every size it has blocks for;
- turn and curve points (POINT, layers 2 and 3) lie on a vertex of the
  block's layer 1 cut line;
- every notch (LINE, layer 4) starts on the cut line.

Exits 1 if any file fails, after a summary of all of them.
"""

from __future__ import annotations

import logging
import math
import re
import sys
from collections import Counter
from pathlib import Path

import ezdxf
from ezdxf import recover

# Coordinates are written to 0.001 mm.
TOLERANCE_MM = 0.01
AAMA_LAYERS = {"1", "2", "3", "4", "7", "8", "11", "13", "14", "15"}


class Warnings(logging.Handler):
    """What ezdxf logs as a warning while it reads a file: listed, not failed."""

    def __init__(self):
        super().__init__(logging.WARNING)
        self.messages: list[str] = []

    def emit(self, record):
        self.messages.append(record.getMessage())


WARNINGS = Warnings()
logging.getLogger("ezdxf").addHandler(WARNINGS)
logging.getLogger("ezdxf").propagate = False


def segments(points):
    return [(points[i], points[(i + 1) % len(points)]) for i in range(len(points))]


def distance_to_segment(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0.0 if length == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
    return math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1])


def ring_of(polyline):
    return [(v.dxf.location.x, v.dxf.location.y) for v in polyline.vertices]


def check_file(path: Path):
    problems: list[str] = []
    WARNINGS.messages.clear()

    # 1. The forgiving reader and its auditor.
    doc, auditor = recover.readfile(str(path))
    recover_errors = len(auditor.errors)
    recover_fixes = len(auditor.fixes)
    for entry in auditor.errors:
        problems.append(f"recover auditor error: {entry.message}")
    for entry in auditor.fixes:
        problems.append(f"recover auditor fix: {entry.message}")

    # 2. The strict reader, audited again.
    strict = ezdxf.readfile(str(path))
    audit = strict.audit()
    for entry in audit.errors:
        problems.append(f"audit error: {entry.message}")
    for entry in audit.fixes:
        problems.append(f"audit fix: {entry.message}")

    # 3. Header: R12, millimetres.
    header = strict.header
    if strict.dxfversion != "AC1009":
        problems.append(f"version {strict.dxfversion}, not AC1009 (R12)")
    if header.get("$INSUNITS") != 4:
        problems.append(f"$INSUNITS is {header.get('$INSUNITS')}, not 4 (mm)")
    if header.get("$MEASUREMENT") != 1:
        problems.append(f"$MEASUREMENT is {header.get('$MEASUREMENT')}, not 1 (metric)")

    # 4. Blocks and their INSERTs.
    msp = strict.modelspace()
    blocks = [block for block in strict.blocks if not block.name.startswith("*")]
    inserts = msp.query("INSERT")
    inserted = Counter(insert.dxf.name for insert in inserts)
    names = {block.name for block in blocks}
    for block in blocks:
        if inserted[block.name] == 0:
            problems.append(f"block {block.name} is never inserted")
    for name in inserted:
        if name not in names:
            problems.append(f"INSERT names a missing block {name}")

    # 5. Layers in use are in the table.
    table = {layer.dxf.name for layer in strict.layers}
    used = Counter()
    for entity in [*msp, *(entity for block in blocks for entity in block)]:
        layer = entity.dxf.get("layer", "0")
        used[layer] += 1
        if layer not in table:
            problems.append(f"{entity.dxftype()} on layer {layer}, which is not in the LAYER table")
    unknown = set(used) - AAMA_LAYERS - {"0"}
    if unknown:
        problems.append(f"layers outside the AAMA set: {sorted(unknown)}")

    # 6. Style text, outside the blocks.
    style = [text.dxf.text for text in msp.query("TEXT")]
    sample = next((line for line in style if line.startswith("Sample Size:")), None)
    if not sample:
        problems.append("no 'Sample Size:' in the style text")
    if "Units: METRIC" not in style:
        problems.append("no 'Units: METRIC' in the style text")
    size_list = next((line for line in style if line.startswith("Size List:")), None)
    graded = size_list is not None
    sizes = size_list.split(":", 1)[1].split() if size_list else []

    # 7. Each block: keywords, points on the cut line, notches from it.
    block_sizes = Counter()
    points_checked = notches_checked = 0
    for block in blocks:
        texts = [entity.dxf.text for entity in block.query("TEXT") if entity.dxf.layer == "1"]
        piece = next((t for t in texts if t.startswith("Piece Name:")), None)
        size = next((t.split(":", 1)[1].strip() for t in texts if t.startswith("Size:")), None)
        if not piece:
            problems.append(f"block {block.name}: no 'Piece Name:' on layer 1")
        if not size:
            problems.append(f"block {block.name}: no 'Size:' on layer 1")
        else:
            block_sizes[size] += 1
            if graded and not block.name.endswith(f"_{re.sub(r'[^A-Za-z0-9_-]', '_', size)}"):
                problems.append(f"block {block.name}: 'Size: {size}' but its name says otherwise")

        cuts = [ring_of(entity) for entity in block.query("POLYLINE") if entity.dxf.layer == "1"]
        if len(cuts) != 1:
            problems.append(f"block {block.name}: {len(cuts)} cut lines on layer 1, not 1")
            continue
        cut = cuts[0]
        if len(cut) < 3:
            problems.append(f"block {block.name}: cut line has {len(cut)} vertices")
            continue

        for point in block.query("POINT"):
            if point.dxf.layer not in ("2", "3"):
                continue
            points_checked += 1
            at = (point.dxf.location.x, point.dxf.location.y)
            nearest = min(math.hypot(at[0] - v[0], at[1] - v[1]) for v in cut)
            if nearest > TOLERANCE_MM:
                kind = "turn" if point.dxf.layer == "2" else "curve"
                problems.append(f"block {block.name}: {kind} point {at} is {nearest:.3f} mm off the nearest cut-line vertex")

        for line in block.query("LINE"):
            if line.dxf.layer != "4":
                continue
            notches_checked += 1
            start = (line.dxf.start.x, line.dxf.start.y)
            off = min(distance_to_segment(start, a, b) for a, b in segments(cut))
            if off > TOLERANCE_MM:
                problems.append(f"block {block.name}: notch starting {start} is {off:.3f} mm off the cut line")

    if graded:
        if set(block_sizes) != set(sizes):
            problems.append(f"Size List {sizes} but blocks in {sorted(block_sizes)}")
        if len(set(block_sizes.values())) > 1:
            problems.append(f"sizes have different piece counts: {dict(block_sizes)}")
    if sample and graded and sample.split(":", 1)[1].strip() not in sizes:
        problems.append(f"{sample} is not in the Size List")

    units = "mm" if header.get("$INSUNITS") == 4 else f"units {header.get('$INSUNITS')}"
    summary = (
        f"{path.name:36} {'R12' if strict.dxfversion == 'AC1009' else strict.dxfversion} {units}  blocks {len(blocks):3}  inserts {len(inserts):3}  sizes {len(block_sizes)}"
        f"  points {points_checked:4}  notches {notches_checked:3}  recover errors {recover_errors} fixes {recover_fixes}"
        f"  audit errors {len(audit.errors)} fixes {len(audit.fixes)}  warnings {len(WARNINGS.messages)}  {'OK' if not problems else f'{len(problems)} PROBLEMS'}"
    )
    return summary, problems, list(WARNINGS.messages)


def main(args: list[str]):
    files: list[Path] = []
    for arg in args:
        path = Path(arg)
        files.extend(sorted(path.glob("*.dxf")) if path.is_dir() else [path])
    if not files:
        print("validate-dxf: no DXF files given", file=sys.stderr)
        return 2

    print(f"ezdxf {ezdxf.__version__}, {len(files)} DXF files")
    failed = 0
    for path in files:
        summary, problems, warnings = check_file(path)
        print(summary)
        for warning in warnings[:5]:
            print(f"    ezdxf warning: {warning}")
        for problem in problems[:20]:
            print(f"    {problem}")
        if len(problems) > 20:
            print(f"    … and {len(problems) - 20} more")
        failed += bool(problems)

    print(f"{len(files) - failed} of {len(files)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
