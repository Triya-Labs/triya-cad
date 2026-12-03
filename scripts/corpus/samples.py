"""Writes the start screen's sample drawings, corpus/public/self-authored/samples/ (M10-24).

Six drawings made for Triya CAD (DEC-047: authored here, nothing copied), each started from the
bundled Triya ISO template (assets/templates/triya-iso.dxf, millimetres, ISO-25 dimension styles)
as a drafter starts one, so they show its layers, linetypes, text and dimension styles:

- flanged-shaft.dxf: a flanged shaft in two views, the front view a half section (hatched, its
  flange's bolt hole turned into the cutting plane), centre lines, toleranced dimensions (k6 and
  h6 fits, a keyway depth) and ISO 1302 surface texture symbols;
- pressure-vessel.dxf: a horizontal pressure vessel's general arrangement, elevation and end view,
  on two saddles, with weld neck flanges, a nozzle detail and a nozzle schedule table, leaders
  naming the nozzles;
- house-plan.dxf: a small single-storey house, filled walls, door and window blocks, room names
  with their areas, the bathroom and kitchen floors hatched, running dimensions;
- pipe-rack.dxf: a two-tier pipe rack's cross-section elevation, I-section columns and beams on
  concrete pedestals, pipes on a layer per service with their line numbers on multileaders;
- single-line.dxf: an electrical single-line diagram, a transformer, breakers and loads as blocks
  whose attributes give their tags and ratings, on an 11 kV and a 415 V busbar;
- shaft-sheet.dxf: the flanged shaft plotted: Layout1 an A3 sheet with a border, the title block
  filled in, and two viewports, the views at 1:1 and the keyway end at 2:1; it opens on the sheet
  (TILEMODE 0).

The vessel's flanges, saddle and nozzle and the shaft's surface texture symbols are Triya's own
Library parts (@triya/library), under the names the Library palette gives them, read from
scripts/corpus/samples/library-parts.json, which packages/library/test/samples.test.ts
keeps in step with the library (`pnpm samples:library`).

Run from the repository root with the pinned ezdxf of scripts/dxf-audit/requirements.txt:

    python3 -I scripts/corpus/samples.py

Output is byte-for-byte reproducible (fixed metadata, string hashing pinned), so the committed
files' sha256 in corpus/corpus.json only change when this script, the template or the library
parts do.
"""

from __future__ import annotations

import io
import json
import math
import os
import pathlib
import sys

import ezdxf
from ezdxf.enums import MTextEntityAlignment, TextEntityAlignment
from ezdxf.math import Vec2
from ezdxf.render import mleader

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "corpus/public/self-authored/samples"
TEMPLATE = ROOT / "assets/templates/triya-iso.dxf"
LIBRARY = ROOT / "scripts/corpus/samples/library-parts.json"

# ---------------------------------------------------------------------------------------------
# Common pieces


def new_drawing(layers: tuple[tuple[str, int, str, int], ...]) -> ezdxf.document.Drawing:
    """A drawing started from the Triya ISO template, with the drawing's own layers: (name, ACI
    colour, linetype, lineweight in 1/100 mm or -3 default)."""
    doc = ezdxf.readfile(TEMPLATE)
    EDGES.clear()
    for name, color, linetype, lineweight in layers:
        doc.layers.add(name, color=color, linetype=linetype, lineweight=lineweight)
    doc.header["$LWDISPLAY"] = 1
    # The template's sheets' limits start at -0.0 (ezdxf's page setup), which a save writes back
    # as 0: start them at 0, as AutoCAD writes them.
    doc.header["$PLIMMIN"] = (0.0, 0.0)
    for name in ("Layout1", "Layout2"):
        doc.layouts.get(name).dxf_layout.dxf.limmin = (0.0, 0.0)
    return doc


def library() -> dict[str, dict]:
    return {b["name"]: b for b in json.loads(LIBRARY.read_text())["blocks"]}


LINETYPES = {"visible": "BYBLOCK", "hatch": "BYBLOCK", "hidden": "HIDDEN2", "center": "CENTER2"}

ALIGN = {
    (0, 0): TextEntityAlignment.LEFT,
    (1, 0): TextEntityAlignment.CENTER,
    (2, 0): TextEntityAlignment.RIGHT,
    (0, 1): TextEntityAlignment.BOTTOM_LEFT,
    (1, 1): TextEntityAlignment.BOTTOM_CENTER,
    (2, 1): TextEntityAlignment.BOTTOM_RIGHT,
    (0, 2): TextEntityAlignment.MIDDLE_LEFT,
    (1, 2): TextEntityAlignment.MIDDLE_CENTER,
    (2, 2): TextEntityAlignment.MIDDLE_RIGHT,
    (0, 3): TextEntityAlignment.TOP_LEFT,
    (1, 3): TextEntityAlignment.TOP_CENTER,
    (2, 3): TextEntityAlignment.TOP_RIGHT,
}


def library_block(doc, name: str) -> str:
    """Defines the Library's block `name` as packages/library's addPartsBlock does: its parts on
    layer 0 ByBlock, hidden edges and centre lines on the template's HIDDEN2 and CENTER2."""
    if name in doc.blocks:
        return name
    spec = library()[name]
    blk = doc.blocks.new(name)
    blk.block.dxf.description = spec["description"]
    blk.block_record.dxf.units = 4
    for part in spec["parts"]:
        g = part["geom"]
        attribs = {
            "layer": "0",
            "color": 0,
            "linetype": LINETYPES[part["role"]],
            "lineweight": -2,
        }
        kind = g["kind"]
        if kind == "LINE":
            blk.add_line(xy(g["start"]), xy(g["end"]), dxfattribs=attribs)
        elif kind == "CIRCLE":
            blk.add_circle(xy(g["center"]), g["radius"], dxfattribs=attribs)
        elif kind == "LWPOLYLINE":
            blk.add_lwpolyline(
                [(v["x"], v["y"], v["bulge"]) for v in g["vertices"]],
                format="xyb",
                close=g["closed"],
                dxfattribs=attribs,
            )
        elif kind == "HATCH":
            del attribs["linetype"]
            h = blk.add_hatch(dxfattribs=attribs)
            if g["solid"]:
                h.set_solid_fill(color=0, style=g["style"])
            else:
                # A user-defined pattern: one line at the hatch's angle, its scale the spacing.
                h.set_pattern_fill(
                    "_USER",
                    color=0,
                    angle=math.degrees(g["patternAngle"]),
                    scale=g["patternScale"],
                    style=g["style"],
                    pattern_type=0,
                    definition=[[0.0, (0.0, 0.0), (0.0, 1.0), []]],
                )
            for loop in g["loops"]:
                p = loop["polyline"]
                h.paths.add_polyline_path(
                    [(v["x"], v["y"], v["bulge"]) for v in p["vertices"]],
                    is_closed=p["closed"],
                    flags=loop["flags"],
                )
        elif kind == "TEXT":
            attribs["style"] = doc.header["$TEXTSTYLE"]
            del attribs["linetype"]
            t = blk.add_text(g["value"], height=g["height"], dxfattribs=attribs)
            t.set_placement(xy(g["position"]), align=ALIGN[(g["halign"], g["valign"])])
        else:
            raise ValueError(kind)
    return name


def xy(p: dict) -> tuple[float, float]:
    return (p["x"], p["y"])


def text(space, value: str, at, height: float, layer: str = "TEXT", align=None, **attribs):
    t = space.add_text(value, height=height, dxfattribs={"layer": layer, **attribs})
    t.set_placement(at, align=align or TextEntityAlignment.LEFT)
    return t


def mtext(space, value: str, at, height: float, layer: str = "NOTES", width: float = 0.0,
          attach=MTextEntityAlignment.TOP_LEFT):
    m = space.add_mtext(value, dxfattribs={"layer": layer, "char_height": height})
    if width:
        m.dxf.width = width
    m.set_location(at, attachment_point=attach)
    return m


# The straight edges drawn so far by outline(), by space, layer and properties.
EDGES: dict[tuple, list[tuple[tuple[float, float], tuple[float, float]]]] = {}
EPS = 1e-6  # OVERKILL's default tolerance


def outline(space, pts, layer: str, **attribs) -> None:
    """A closed outline of straight edges, less what earlier outlines with the same properties
    in the same space already draw (M11-28): pieces that meet, a wall at a junction, a beam at a
    column's face, a shoe on a beam, table cells, draw their shared edge once, as a drafter
    draws it, so that OVERKILL (the Health palette's "Duplicate objects") finds nothing to
    delete. What is left is drawn as the closed polyline, or as open polylines between the
    shared stretches; it looks the same."""
    key = (space.layout_key, layer, tuple(sorted(attribs.items())))
    drawn = EDGES.setdefault(key, [])
    n = len(pts)
    edges = [(pts[i], pts[(i + 1) % n]) for i in range(n)]
    # Each edge's pieces not on an edge drawn before: (start, end) points, in the edge's order.
    pieces: list[tuple[tuple[float, float], tuple[float, float]]] = []
    cut = False
    for p, q in edges:
        length = math.dist(p, q)
        ux, uy = (q[0] - p[0]) / length, (q[1] - p[1]) / length
        along = lambda a: (a[0] - p[0]) * ux + (a[1] - p[1]) * uy  # noqa: E731
        off = lambda a: abs((a[0] - p[0]) * uy - (a[1] - p[1]) * ux)  # noqa: E731
        spans = []
        for a, b in drawn:
            if off(a) <= EPS and off(b) <= EPS:
                lo, hi = sorted((along(a), along(b)))
                lo, hi = max(lo, 0.0), min(hi, length)
                if hi - lo > EPS:
                    spans.append((lo, hi))
        at, kept = 0.0, []
        for lo, hi in sorted(spans):
            if lo > at + EPS:
                kept.append((at, lo))
            at = max(at, hi)
        if length - at > EPS:
            kept.append((at, length))
        cut = cut or kept != [(0.0, length)]
        point = lambda t: p if t == 0.0 else q if t == length else (  # noqa: E731
            p[0] + ux * t, p[1] + uy * t)
        pieces += [(point(lo), point(hi)) for lo, hi in kept]
    drawn += edges
    dxfattribs = {"layer": layer, **attribs}
    if not pieces:
        return
    if not cut:
        space.add_lwpolyline(pts, close=True, dxfattribs=dxfattribs)
        return
    # Runs of pieces end to end, starting after a gap (there is one: something was cut).
    start = next(i for i in range(len(pieces)) if pieces[i - 1][1] != pieces[i][0])
    runs: list[list[tuple[float, float]]] = []
    for a, b in pieces[start:] + pieces[:start]:
        if runs and runs[-1][-1] == a:
            runs[-1].append(b)
        else:
            runs.append([a, b])
    for run in runs:
        space.add_lwpolyline(run, dxfattribs=dxfattribs)


def rect(space, x0, y0, x1, y1, layer: str, **attribs) -> None:
    outline(space, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], layer, **attribs)


def hatch(space, loops, layer: str, pattern: str = "ANSI31", scale: float = 1.0,
          angle: float = 0.0, color: int = 256, solid: bool = False):
    h = space.add_hatch(color=color, dxfattribs={"layer": layer})
    if solid:
        h.set_solid_fill(color=color)
    else:
        h.set_pattern_fill(pattern, color=color, scale=scale, angle=angle)
    for loop in loops:
        h.paths.add_polyline_path(loop, is_closed=True)
    return h


def linear(space, p1, p2, base, angle: float = 0.0, text: str = "<>", dimstyle: str = "ISO-25",
           **override):
    d = space.add_linear_dim(
        base=base, p1=p1, p2=p2, angle=angle, text=text, dimstyle=dimstyle,
        override=override or None, dxfattribs={"layer": "DIMENSIONS"},
    )
    d.render()
    # AutoCAD draws the default closed filled arrowhead in a dimension's block as a SOLID, DIMASZ
    # long and DIMASZ / 3 wide at its base, where ezdxf inserts its own _CLOSEDFILLED block: the
    # stored block gets AutoCAD's SOLID in place of each such insert.
    block = space.doc.blocks.get(d.dimension.dxf.geometry)
    for arrow in block.query("INSERT[name=='_CLOSEDFILLED']"):
        tip = Vec2(arrow.dxf.insert)
        size = arrow.dxf.xscale
        back = Vec2.from_deg_angle(arrow.dxf.rotation + 180.0, size)
        side = back.orthogonal().normalize(size / 6.0)
        block.add_solid([tip + back + side, tip + back - side, tip, tip],
                        dxfattribs={"layer": arrow.dxf.layer, "color": arrow.dxf.color})
        block.delete_entity(arrow)
    return d


def leader(space, content: str, target, at, height: float, style_scale: float = 1.0,
           side=mleader.ConnectionSide.left, layer: str = "DIMENSIONS"):
    """A multileader from `target` to MTEXT `content` landing at `at`."""
    ml = space.add_multileader_mtext("Standard", dxfattribs={"layer": layer})
    ml.set_content(content, char_height=height, alignment=mleader.TextAlignment.left)
    ml.set_arrow_properties(size=height)
    ml.set_overall_scaling(style_scale)
    ml.add_leader_line(side, [Vec2(target)])
    ml.build(insert=Vec2(at))
    return ml


def model_view(doc, x0, y0, x1, y1) -> None:
    """Model space opens on the box (with a margin), not on the template's limits."""
    w, h = x1 - x0, y1 - y0
    doc.set_modelspace_vport(height=max(h, w / 1.6) * 1.1, center=((x0 + x1) / 2, (y0 + y1) / 2))


def fit_layouts(doc, x0, y0, x1, y1, scale: float, names=("Layout1", "Layout2")) -> None:
    """Each layout's viewport (the template's, on its A3 sheet) shows the drawing's box at the
    standard `scale` (paper units per drawing unit), centred, as a drafter sets it: Layout2 too
    (M11-01, A-005), which otherwise kept the template's 1:1 view of the origin."""
    for name in names:
        layout = doc.layouts.get(name)
        vp = [e for e in layout.query("VIEWPORT") if e.dxf.id != 1][0]
        vp.dxf.view_center_point = ((x0 + x1) / 2, (y0 + y1) / 2)
        vp.dxf.view_height = vp.dxf.height / scale


# ---------------------------------------------------------------------------------------------
# 1 and 6: the flanged shaft

SHAFT_LAYERS = (
    ("OUTLINE", 7, "Continuous", 50),
    ("THIN", 7, "Continuous", 25),
)

# The shaft's profile above its axis: (x, radius) corners from the flange's face, millimetres.
# Flange Ø120 x 16 with 1 mm chamfers, body Ø45 (R2 fillet to the flange), bearing seat Ø40 k6,
# end Ø32 h6 with a 1 mm chamfer and a 10 P9 keyway 5 deep from x 142 to 170; bore Ø16.
BORE = 8.0
FLANGE_R, FLANGE_T = 60.0, 16.0
PCD_R, HOLE_R = 45.0, 5.5
KEY = (142.0, 170.0, 11.0)  # keyway from, to, and the radius of its floor
LENGTH = 176.0
END_VIEW_X = 270.0  # the end view's centre


# The toleranced dimensions' styles, ISO-25 with the tolerance (DIMTP, DIMTM, DIMTDEC; DIMTOL on,
# DIMTFAC 0.7), a style each as a drafter keeps them (M11-28): a tolerance given as DSTYLE
# overrides is a dimension override, which the Health palette counts.
SHAFT_TOLERANCES = {
    "ISO-25 TOL 0.05": (0.05, 0.05, 2),
    "ISO-25 FIT k6": (0.018, -0.002, 3),
    "ISO-25 FIT h6": (0.0, 0.016, 3),
    "ISO-25 TOL -0.2": (0.0, 0.2, 1),
}


def tolerance_styles(doc) -> None:
    for name, (tp, tm, dec) in SHAFT_TOLERANCES.items():
        style = doc.dimstyles.duplicate_entry("ISO-25", name)
        style.dxf.dimtol = 1
        style.dxf.dimtp = tp
        style.dxf.dimtm = tm
        style.dxf.dimtfac = 0.7
        style.dxf.dimtdec = dec


def shaft_profile(keyway: bool) -> list[tuple[float, float, float]]:
    """The outline above the axis from the flange's face round to the shaft's end, (x, y, bulge);
    the R2 fillet as an arc (bulge tan(90°/4))."""
    f = math.tan(math.radians(90) / 4)
    pts = [
        (0, FLANGE_R - 1, 0), (1, FLANGE_R, 0), (FLANGE_T - 1, FLANGE_R, 0),
        (FLANGE_T, FLANGE_R - 1, 0), (FLANGE_T, 24.5, f), (FLANGE_T + 2, 22.5, 0),
        (96, 22.5, 0), (96, 20, 0), (136, 20, 0), (136, 16, 0),
    ]
    if keyway:
        k0, k1, kr = KEY
        pts += [(k0, 16, 0), (k0, kr, 0), (k1, kr, 0), (k1, 16, 0)]
    pts += [(LENGTH - 1, 16, 0), (LENGTH, 15, 0)]
    return pts


def shaft(doc, titled: bool = True) -> None:
    """The shaft's two views; `titled`, its title and notes too (a sheet has them on paper)."""
    msp = doc.modelspace()
    tolerance_styles(doc)
    top = shaft_profile(keyway=True)
    # The upper half, cut on the axis: the material between the bore and the outline, the bolt
    # hole at the top (90°, in the cutting plane) splitting the flange.
    hole_lo, hole_hi = PCD_R - HOLE_R, PCD_R + HOLE_R
    inner = [(0, BORE, 0), (0, hole_lo, 0), (FLANGE_T, hole_lo, 0)] + top[4:] + [(LENGTH, BORE, 0)]
    outer = [(0, hole_hi, 0)] + top[:4] + [(FLANGE_T, hole_hi, 0)]
    for loop in (inner, outer):
        msp.add_lwpolyline(loop, format="xyb", close=True, dxfattribs={"layer": "OUTLINE"})
    hatch(msp, [inner, outer], "HATCH", "ANSI31", scale=1.0)

    # The lower half, seen: the outline mirrored (the keyway is on top) and the edges across it,
    # each from where the outline leaves off (at a step, its smaller radius: the outline draws
    # the step's face, M11-28). The upper half's inner loop draws the bore's far side.
    lower = [(x, -y, -b) for x, y, b in shaft_profile(keyway=False)]
    msp.add_lwpolyline(
        [(0, 0, 0)] + lower + [(LENGTH, 0, 0)], format="xyb", dxfattribs={"layer": "OUTLINE"}
    )
    for x, y in ((1, FLANGE_R - 1), (FLANGE_T - 1, FLANGE_R - 1), (FLANGE_T + 2, 22.5),
                 (96, 20), (136, 16), (LENGTH - 1, 15)):
        msp.add_line((x, -y), (x, 0), dxfattribs={"layer": "OUTLINE"})

    # Centre lines: the axis and the two bolt holes in the view.
    msp.add_line((-6, 0), (LENGTH + 6, 0), dxfattribs={"layer": "CENTER"})
    for y in (PCD_R, -PCD_R):
        msp.add_line((-4, y), (FLANGE_T + 4, y), dxfattribs={"layer": "CENTER"})
    # The hole below the axis, hidden.
    for y in (-hole_lo, -hole_hi):
        msp.add_line((0, y), (FLANGE_T, y), dxfattribs={"layer": "HIDDEN"})

    # The end view, from the left (ISO first angle: drawn on the right).
    cx = END_VIEW_X
    for r, layer in ((FLANGE_R, "OUTLINE"), (FLANGE_R - 1, "OUTLINE"), (BORE, "OUTLINE")):
        msp.add_circle((cx, 0), r, dxfattribs={"layer": layer})
    msp.add_circle((cx, 0), PCD_R, dxfattribs={"layer": "CENTER"})
    for i in range(6):
        a = math.radians(90 + 60 * i)
        hx, hy = cx + PCD_R * math.cos(a), PCD_R * math.sin(a)
        msp.add_circle((hx, hy), HOLE_R, dxfattribs={"layer": "OUTLINE"})
        # Each hole's radial centre line, but at the top and bottom, where the vertical centre
        # line is the hole's (M11-28).
        if i % 3 == 0:
            continue
        msp.add_line(
            (cx + (PCD_R - 8) * math.cos(a), (PCD_R - 8) * math.sin(a)),
            (cx + (PCD_R + 8) * math.cos(a), (PCD_R + 8) * math.sin(a)),
            dxfattribs={"layer": "CENTER"},
        )
    msp.add_line((cx - 68, 0), (cx + 68, 0), dxfattribs={"layer": "CENTER"})
    msp.add_line((cx, -68), (cx, 68), dxfattribs={"layer": "CENTER"})

    # Dimensions: lengths below, the flange above, diameters across the views.
    linear(msp, (0, -FLANGE_R + 1), (LENGTH, -15), base=(0, -82))
    linear(msp, (FLANGE_T, -22.5), (96, -22.5), base=(0, -70))
    linear(msp, (96, -20), (136, -20), base=(0, -70), dimstyle="ISO-25 TOL 0.05")
    linear(msp, (136, -16), (LENGTH, -15), base=(0, -70))
    linear(msp, (0, FLANGE_R - 1), (FLANGE_T, FLANGE_R - 1), base=(0, 70))
    linear(msp, (136, 16), (KEY[0], KEY[2]), base=(0, 30))
    linear(msp, (KEY[0], KEY[2]), (KEY[1], KEY[2]), base=(0, 30))
    linear(msp, (1, FLANGE_R), (1, -FLANGE_R), base=(-14, 0), angle=90, text="%%c<>")
    linear(msp, (60, 22.5), (60, -22.5), base=(60, 0), angle=90, text="%%c<>")
    linear(msp, (118, 20), (118, -20), base=(118, 0), angle=90, text="%%c<> k6",
           dimstyle="ISO-25 FIT k6")
    linear(msp, (139, 16), (139, -16), base=(139, 0), angle=90, text="%%c<> h6",
           dimstyle="ISO-25 FIT h6")
    # The keyway's depth as d - t1.
    linear(msp, (KEY[1], KEY[2]), (LENGTH - 1, -16), base=(LENGTH + 14, 0), angle=90,
           dimstyle="ISO-25 TOL -0.2")
    linear(msp, (cx - PCD_R * math.cos(math.radians(30)), -PCD_R / 2),
           (cx + PCD_R * math.cos(math.radians(30)), -PCD_R / 2), base=(cx, -78),
           text="%%c90 PCD")

    leader(msp, "6x %%c11 THRU\\PEQ SP", (cx + PCD_R * math.cos(math.radians(30)) + 3.9,
                                          PCD_R / 2 + 2.25), (cx + 42, 74), 2.5)
    leader(msp, "%%c16 THRU", (78, BORE), (86, 42), 2.5)
    leader(msp, "1x45°", (LENGTH - 0.5, -15.5), (LENGTH + 26, -40), 2.5)

    # Surface texture, the Library's ISO 1302 symbols standing on the surfaces they mark.
    surf = library()
    fine = next(n for n, b in surf.items() if "Ra 0.8" in b["description"])
    rough = next(n for n, b in surf.items() if "Ra 3.2" in b["description"])
    msp.add_blockref(library_block(doc, fine), (100, 20), dxfattribs={"layer": "DIMENSIONS"})
    msp.add_blockref(library_block(doc, rough), (28, 22.5), dxfattribs={"layer": "DIMENSIONS"})

    if not titled:
        return
    text(msp, "FLANGED SHAFT", (0, 112), 5.0, layer="TEXT")
    text(msp, "HALF SECTION, VIEW FROM LEFT", (0, 104), 2.5, layer="TEXT")
    mtext(
        msp,
        "NOTES\\P"
        "1. MATERIAL: STEEL C45E (EN 10083-2), QUENCHED AND TEMPERED.\\P"
        "2. GENERAL TOLERANCES ISO 2768-m.\\P"
        "3. BREAK SHARP EDGES 0,3 MAX.\\P"
        "4. KEYWAY 10 P9 x 28, ISO/R 773.",
        (200, -96),
        2.5,
        width=150,
    )


def flanged_shaft() -> ezdxf.document.Drawing:
    doc = new_drawing(SHAFT_LAYERS)
    shaft(doc)
    model_view(doc, -30, -110, 360, 118)
    fit_layouts(doc, -30, -110, 360, 118, 0.5)
    return doc


# The sheet: an A3 (420 x 297) layout with a 10 mm border (20 on the left, for filing), the
# title block at the lower right with the notes over it, the views at 1:1 above and the keyway
# end at 2:1 in the lower left.
SHEET_W, SHEET_H = 420.0, 297.0


def shaft_sheet() -> ezdxf.document.Drawing:
    doc = new_drawing(SHAFT_LAYERS)
    shaft(doc, titled=False)
    model_view(doc, -30, -110, 360, 118)
    # Layout2, the template's sheet, shows the shaft as the flanged-shaft sample's sheets do.
    fit_layouts(doc, -30, -110, 360, 118, 0.5, names=("Layout2",))
    sheet = doc.layouts.get("Layout1")
    # The template's viewport goes; two of the drafter's own take its place.
    for vp in [e for e in sheet.query("VIEWPORT") if e.dxf.id != 1]:
        sheet.delete_entity(vp)
    rect(sheet, 20, 10, SHEET_W - 10, SHEET_H - 10, "TITLE")
    # The views at 1:1: model x -30..350, y -90..80 on paper x 25..405, y 103..273.
    main = sheet.add_viewport(
        center=(215.0, 188.0), size=(380.0, 170.0), view_center_point=(160.0, -5.0),
        view_height=170.0, dxfattribs={"layer": "VIEWPORT"},
    )
    # The keyway end at 2:1: model x 128..182, y -19..21 on paper x 22..130, y 14..94.
    detail = sheet.add_viewport(
        center=(76.0, 54.0), size=(108.0, 80.0), view_center_point=(155.0, 1.0),
        view_height=40.0, dxfattribs={"layer": "VIEWPORT"},
    )
    for vp in (main, detail):
        vp.dxf.flags = vp.dxf.flags | 16384  # display locked, as a plotted view is
    text(sheet, "DETAIL X (2:1)", (136, 16), 3.5, layer="TEXT")
    # Where the detail is, ringed on the main view: model (156, 1) is paper (211, 194).
    sheet.add_circle((211, 194), 26, dxfattribs={"layer": "THIN"})
    text(sheet, "X", (232, 214), 5.0, layer="TEXT")
    mtext(
        sheet,
        "NOTES\\P"
        "1. MATERIAL: STEEL C45E (EN 10083-2), QUENCHED AND TEMPERED.\\P"
        "2. GENERAL TOLERANCES ISO 2768-m.\\P"
        "3. BREAK SHARP EDGES 0,3 MAX.\\P"
        "4. KEYWAY 10 P9 x 28, ISO/R 773.",
        (232, 98),
        2.5,
        width=176,
    )
    title = sheet.add_blockref("TRIYA-TITLE-BLOCK", (SHEET_W - 10, 10),
                               dxfattribs={"layer": "TITLE"})
    title.add_auto_attribs({
        "PROJECT": "TRIYA CAD SAMPLES",
        "CLIENT": "OPEN ENGINEERING TOOLS",
        "TITLE": "FLANGED SHAFT",
        "DRAWN": "TRIYA",
        "CHECKED": "-",
        "APPROVED": "-",
        "DATE": "2026-12-01",
        "DWGNO": "TRY-0001",
        "REV": "A",
        "SCALE": "1:1, 2:1",
        "SHEET": "1/1",
    })
    doc.layouts.set_active_layout("Layout1")
    doc.header["$TILEMODE"] = 0
    return doc


# ---------------------------------------------------------------------------------------------
# 2: the pressure vessel's general arrangement, at 1:20

VESSEL_LAYERS = (
    ("EQUIPMENT", 7, "Continuous", 50),
    ("NOZZLES", 4, "Continuous", 35),
    ("SUPPORTS", 30, "Continuous", 35),
    ("TABLE", 7, "Continuous", 25),
)
R = 600.0  # the shell's outside radius: OD 1200
TT = 3600.0  # tangent to tangent
HEAD = 300.0  # a 2:1 ellipsoidal head's depth
SADDLES = (600.0, 3000.0)
FACE = 250.0  # a nozzle's flange face from the shell's outside
END_X = 5000.0  # the end view's centre
DETAIL = (7100.0, -300.0)  # where detail A's nozzle meets the shell
DETAIL_SCALE = 4.0  # 1:5 on a 1:20 drawing

# The nozzles: mark, size, flange block (side view), x along the vessel, top (1) or bottom (-1),
# service. The manhole M1 is on the left head.
NOZZLES = (
    ("N1", "NPS 4", "ASME_B16.5_WN_CL150_NPS4_SIDE", 900.0, 1, "INLET"),
    ("N2", "NPS 3", "ASME_B16.5_WN_CL150_NPS3_SIDE", 2700.0, -1, "OUTLET"),
    ("N3", "NPS 2", "ASME_B16.5_WN_CL150_NPS2_SIDE", 3200.0, 1, "VENT"),
    ("N4", "NPS 2", "ASME_B16.5_WN_CL150_NPS2_SIDE", 1800.0, -1, "DRAIN"),
)
NECK_OD = {"NPS 2": 60.3, "NPS 3": 88.9, "NPS 4": 114.3, "NPS 20": 508.0}


def hub_length(name: str) -> float:
    """How far a side-view flange block runs from its face to its hub's end (+X)."""
    parts = library()[name]["parts"]
    xs = [v["x"] for p in parts if p["geom"]["kind"] == "LWPOLYLINE" for v in p["geom"]["vertices"]]
    return max(xs)


def vessel(doc) -> None:
    msp = doc.modelspace()
    eq = {"layer": "EQUIPMENT"}
    # Elevation: the shell, its heads (half ellipses) and the tangent lines.
    msp.add_line((0, R), (TT, R), dxfattribs=eq)
    msp.add_line((0, -R), (TT, -R), dxfattribs=eq)
    msp.add_ellipse((0, 0), major_axis=(0, R), ratio=HEAD / R, start_param=0, end_param=math.pi,
                    dxfattribs=eq)
    msp.add_ellipse((TT, 0), major_axis=(0, -R), ratio=HEAD / R, start_param=0,
                    end_param=math.pi, dxfattribs=eq)
    for x in (0, TT):
        msp.add_line((x, R), (x, -R), dxfattribs={"layer": "EQUIPMENT", "lineweight": 25})
    msp.add_line((-HEAD - 450, 0), (TT + HEAD + 150, 0), dxfattribs={"layer": "CENTER"})

    # The saddles, side on: base plate, the ribs' outline and the wear plate under the shell.
    sup = {"layer": "SUPPORTS"}
    for x in SADDLES:
        rect(msp, x - 150, -900, x + 150, -884, "SUPPORTS")
        rect(msp, x - 110, -884, x + 110, -R - 22, "SUPPORTS")
        rect(msp, x - 160, -R - 22, x + 160, -R - 10, "SUPPORTS")
        rect(msp, x - 200, -R - 10, x + 200, -R, "SUPPORTS")
        msp.add_line((x, -R + 60), (x, -960), dxfattribs={"layer": "CENTER"})
    text(msp, "FIXED", (SADDLES[0] + 240, -860), 60)
    text(msp, "SLIDING", (SADDLES[1] + 240, -860), 60)

    # The nozzles: a neck from the shell to the flange's hub, the Library flange at its face.
    noz = {"layer": "NOZZLES"}
    for mark, size, flange, x, side, _ in NOZZLES:
        ro = NECK_OD[size] / 2
        face = side * (R + FACE)
        hub = face - side * hub_length(flange)
        rect(msp, x - ro, side * (R - 2), x + ro, hub, "NOZZLES")
        msp.add_blockref(library_block(doc, flange), (x, face),
                         dxfattribs={**noz, "rotation": -90 * side})
        msp.add_line((x, side * (R - 60)), (x, face + side * 60), dxfattribs={"layer": "CENTER"})
    # M1 on the left head, its axis on the vessel's.
    m1 = "ASME_B16.5_WN_CL150_NPS20_SIDE"
    ro = NECK_OD["NPS 20"] / 2
    face = -HEAD - FACE
    head_x = -HEAD * math.sqrt(1 - (ro / R) ** 2)
    rect(msp, face + hub_length(m1), -ro, head_x, ro, "NOZZLES")
    msp.add_blockref(library_block(doc, m1), (face, 0), dxfattribs={**noz, "rotation": 180})

    # End view, from the right: the shell, the Library saddle, the top and bottom nozzles.
    cx = END_X
    msp.add_circle((cx, 0), R, dxfattribs=eq)
    saddle = next(n for n in library() if n.startswith("TRIYA_SADDLE"))
    msp.add_blockref(library_block(doc, saddle), (cx, 0), dxfattribs=sup)
    for mark, size, flange, _, side, _ in NOZZLES[:2]:
        ro = NECK_OD[size] / 2
        face = side * (R + FACE)
        rect(msp, cx - ro, side * (R - 2), cx + ro, face - side * hub_length(flange), "NOZZLES")
        msp.add_blockref(library_block(doc, flange), (cx, face),
                         dxfattribs={**noz, "rotation": -90 * side})
    msp.add_line((cx, R + FACE + 100), (cx, R + 60), dxfattribs={"layer": "CENTER"})

    # Detail A: N1 at 1:5, the Library's set-on nozzle with its flange in section on top.
    nozzle = next(n for n in library() if n.startswith("TRIYA_NOZZLE_SET_ON"))
    dx, dy = DETAIL
    s = DETAIL_SCALE
    msp.add_blockref(library_block(doc, nozzle), (dx, dy),
                     dxfattribs={**noz, "xscale": s, "yscale": s})
    projection = 150.0
    section = "ASME_B16.5_WN_CL150_NPS4_SECTION"
    msp.add_blockref(
        library_block(doc, section),
        (dx, dy + s * (projection + hub_length(section))),
        dxfattribs={**noz, "xscale": s, "yscale": s, "rotation": -90},
    )
    text(msp, "DETAIL A - NOZZLE N1 (1:5)", (dx, dy - 300), 70,
         align=TextEntityAlignment.TOP_CENTER)

    # Dimensions at 1:20 (ISO-25-20).
    d20 = {"dimstyle": "ISO-25-20"}
    linear(msp, (0, R), (TT, R), base=(0, 1120), **d20)
    linear(msp, (0, -R), (SADDLES[0], -900), base=(0, -1200), **d20)
    linear(msp, (SADDLES[0], -900), (SADDLES[1], -900), base=(0, -1200), **d20)
    linear(msp, (SADDLES[1], -900), (TT, -R), base=(0, -1200), **d20)
    linear(msp, (cx, R), (cx, -R), base=(cx - 820, 0), angle=90, text="%%c<> OD", **d20)
    linear(msp, (cx - 525, -900), (cx + 525, -900), base=(cx, -1200), **d20)
    linear(msp, (900 + 57.15, R), (900 + 57.15, R + FACE), base=(1150, 0), angle=90, **d20)

    # Each nozzle named by a leader.
    for mark, _, _, x, side, _ in NOZZLES:
        y = side * (R + FACE - 40)
        leader(msp, mark, (x + 120, y), (x + 420, side * (R + FACE + 220)), 2.5, 20)
    leader(msp, "M1", (-HEAD - FACE + 40, 300), (-HEAD - FACE - 200, 700), 2.5, 20)
    leader(msp, "NAMEPLATE", (2100, R), (2300, 1000), 2.5, 20)

    # The nozzle schedule, a table of lines and texts under the elevation.
    cols = (("MARK", 300), ("SIZE", 450), ("RATING", 650), ("FACING", 450), ("SERVICE", 900))
    rows = [("N1", "NPS 4", "CL150 WN", "RF", "INLET"), ("N2", "NPS 3", "CL150 WN", "RF", "OUTLET"),
            ("N3", "NPS 2", "CL150 WN", "RF", "VENT"), ("N4", "NPS 2", "CL150 WN", "RF", "DRAIN"),
            ("M1", "NPS 20", "CL150 WN", "RF", "MANHOLE")]
    x0, y0, rh = 0.0, -1500.0, 160.0
    text(msp, "NOZZLE SCHEDULE", (x0, y0 + 40), 80, layer="TEXT",
         align=TextEntityAlignment.BOTTOM_LEFT)
    width = sum(w for _, w in cols)
    for i, row in enumerate([tuple(c for c, _ in cols), *rows]):
        top = y0 - i * rh
        x = x0
        for (_, w), value in zip(cols, row):
            rect(msp, x, top - rh, x + w, top, "TABLE")
            text(msp, value, (x + 40, top - rh / 2), 60, layer="TEXT",
                 align=TextEntityAlignment.MIDDLE_LEFT)
            x += w
    rect(msp, x0, y0 - rh * (len(rows) + 1), x0 + width, y0, "TABLE", lineweight=50)

    mtext(
        msp,
        "DESIGN DATA\\P"
        "CODE: ASME VIII DIV. 1\\P"
        "DESIGN PRESSURE: 10 barg / FV\\P"
        "DESIGN TEMPERATURE: 150 °C\\P"
        "SHELL AND HEADS: SA-516 Gr 70, 12 mm\\P"
        "CORROSION ALLOWANCE: 3 mm\\P"
        "HYDROTEST: 13 barg\\P"
        "EMPTY WEIGHT: 3 100 kg",
        (3200, -1500),
        60,
        width=2300,
    )
    text(msp, "HORIZONTAL PRESSURE VESSEL V-101", (-HEAD - 450, 1500), 120)
    text(msp, "GENERAL ARRANGEMENT  1:20", (-HEAD - 450, 1360), 70)
    text(msp, "END VIEW", (cx, -1350), 70, align=TextEntityAlignment.TOP_CENTER)


def pressure_vessel() -> ezdxf.document.Drawing:
    doc = new_drawing(VESSEL_LAYERS)
    doc.header["$LTSCALE"] = 10.0
    vessel(doc)
    model_view(doc, -800, -2550, 7950, 1650)
    fit_layouts(doc, -800, -2550, 7950, 1650, 1 / 25)
    return doc


# ---------------------------------------------------------------------------------------------
# 3: the house's ground floor plan, at 1:50

HOUSE_LAYERS = (
    ("A-WALL", 8, "Continuous", 50),
    ("A-DOOR", 2, "Continuous", 25),
    ("A-GLAZ", 4, "Continuous", 25),
    ("A-FURN", 9, "Continuous", 18),
    ("A-FLOR-PATT", 8, "Continuous", 13),
    ("A-AREA-IDEN", 7, "Continuous", 25),
)
W, D = 12000.0, 9000.0  # outside to outside
EXT, INT = 300.0, 100.0  # wall thicknesses

# The walls, each a rectangle along an axis: (x0, y0, x1, y1, openings along its length as
# (from, to) in the same coordinate).
WALLS = (
    # Outside walls: south and north the full length, west and east between them.
    (0, 0, W, EXT, ((1200, 3000), (4900, 5800), (8000, 10000))),
    (0, D - EXT, W, D, ((1500, 4500), (8000, 10000))),
    (0, EXT, EXT, D - EXT, ((5200, 7200),)),
    (W - EXT, EXT, W, D - EXT, ((4400, 5400),)),
    # Inside walls.
    (4150, EXT, 4250, 3750, ((2600, 3500),)),
    (6450, EXT, 6550, D - EXT, ((2600, 3500), (4400, 5300))),
    (EXT, 3750, 6450, 3850, ((4400, 6300),)),
    (6550, 3750, W - EXT, 3850, ()),
    (6550, 5950, W - EXT, 6050, ((7000, 7900),)),
    (4250, 2150, 6450, 2250, ((5000, 5900),)),
)

# Doors: hinge point, rotation (the block's x along the opening), whether it swings to the
# opening's right (the block mirrored in y), width.
DOORS = (
    ((W - EXT, 4400), 90, False, 1000),  # front door
    ((4150, 2600), 90, False, 900),  # bedroom 1
    ((6550, 2600), 90, True, 900),  # main bedroom
    ((5000, 2150), 0, True, 900),  # bathroom
    ((6450, 5300), 270, False, 900),  # living room
    ((7000, 6050), 0, False, 900),  # kitchen
)

# Windows: (x0, y0) of the opening's outer corner, rotation, width (in 300 walls).
WINDOWS = (
    ((1200, 0), 0, 1800), ((4900, 0), 0, 900), ((8000, 0), 0, 2000),
    ((4500, D), 180, 3000), ((10000, D), 180, 2000), ((0, 7200), 270, 2000),
)

# Rooms: name, inside corners, and where the name goes (clear of the furniture).
ROOMS = (
    ("LIVING ROOM", 300, 3850, 6450, 8700, (3375, 6400)),
    ("KITCHEN", 6550, 6050, 11700, 8700, (9125, 7600)),
    ("ENTRANCE HALL", 6550, 3850, 11700, 5950, (9125, 4900)),
    ("BEDROOM 1", 300, 300, 4150, 3750, (2225, 1000)),
    ("MAIN BEDROOM", 6550, 300, 11700, 3750, (9125, 1000)),
    ("BATHROOM", 4250, 300, 6450, 2150, (5350, 1320)),
    ("HALL", 4250, 2250, 6450, 3750, (5350, 3000)),
)
WET = ("KITCHEN", "BATHROOM")


def wall_pieces(x0, y0, x1, y1, openings):
    """The wall's rectangle less its openings, cut across its long side."""
    along_x = (x1 - x0) >= (y1 - y0)
    lo, hi = (x0, x1) if along_x else (y0, y1)
    pieces, at = [], lo
    for a, b in sorted(openings) + [(hi, hi)]:
        if a > at:
            pieces.append((at, a))
        at = max(at, b)
    out = []
    for a, b in pieces:
        out.append([(a, y0), (b, y0), (b, y1), (a, y1)] if along_x
                   else [(x0, a), (x1, a), (x1, b), (x0, b)])
    return out


def house_blocks(doc) -> None:
    door = doc.blocks.new("DOOR")
    door.block.dxf.description = "Single swing door, 1000 wide (scale x for the width)"
    door.add_lwpolyline([(0, 0), (40, 0), (40, 1000), (0, 1000)], close=True,
                        dxfattribs={"layer": "0"})
    door.add_arc((0, 0), 1000, 0, 90, dxfattribs={"layer": "0", "lineweight": 13})
    win = doc.blocks.new("WINDOW")
    win.block.dxf.description = "Window in a 300 wall, 1000 wide (scale x for the width)"
    for y in (0, 300):
        win.add_line((0, y), (1000, y), dxfattribs={"layer": "0"})
    for y in (140, 160):
        win.add_line((0, y), (1000, y), dxfattribs={"layer": "0", "lineweight": 13})
    for x in (0, 1000):
        win.add_line((x, 0), (x, 300), dxfattribs={"layer": "0"})
    north = doc.blocks.new("NORTH")
    north.add_circle((0, 0), 500, dxfattribs={"layer": "0"})
    north.add_lwpolyline([(0, 650), (-220, -400), (0, -250), (220, -400)], close=True,
                         dxfattribs={"layer": "0"})
    h = north.add_hatch(color=0, dxfattribs={"layer": "0"})
    h.set_solid_fill(color=0)
    h.paths.add_polyline_path([(0, 650), (-220, -400), (0, -250)], is_closed=True)
    t = north.add_text("N", height=300, dxfattribs={"layer": "0"})
    t.set_placement((0, 800), align=TextEntityAlignment.BOTTOM_CENTER)


def house(doc) -> None:
    msp = doc.modelspace()
    house_blocks(doc)
    loops = [p for w in WALLS for p in wall_pieces(*w)]
    hatch(msp, loops, "A-WALL", solid=True)
    for loop in loops:
        outline(msp, loop, "A-WALL", color=7, lineweight=18)
    for at, rotation, right, width in DOORS:
        k = width / 1000
        msp.add_blockref("DOOR", at, dxfattribs={
            "layer": "A-DOOR", "rotation": rotation, "xscale": k, "yscale": -k if right else k})
    for at, rotation, width in WINDOWS:
        msp.add_blockref("WINDOW", at, dxfattribs={
            "layer": "A-GLAZ", "rotation": rotation, "xscale": width / 1000})

    # Some furniture, so the rooms read.
    f = "A-FURN"
    rect(msp, 6750, 8100, 11500, 8700, f)  # kitchen worktop
    rect(msp, 8300, 8200, 9100, 8600, f)  # sink
    rect(msp, 10400, 8150, 11000, 8650, f)  # hob
    for i in range(4):
        msp.add_circle((10560 + (i % 2) * 280, 8280 + (i // 2) * 240), 80, dxfattribs={"layer": f})
    rect(msp, 7900, 6300, 9900, 7000, f)  # table
    rect(msp, 4350, 400, 6350, 1050, f)  # bath
    msp.add_ellipse((5000, 725), (550, 0), 0.45, dxfattribs={"layer": f})
    rect(msp, 5900, 1500, 6350, 2050, f)  # washbasin
    rect(msp, 4350, 1600, 4550, 2050, f)  # WC cistern
    msp.add_ellipse((4800, 1825), (250, 0), 0.72, dxfattribs={"layer": f})
    for x0 in (1425, 8325):  # beds, their heads against the wall, with pillows
        rect(msp, x0, 1650, x0 + 1600, 3650, f)
        rect(msp, x0 + 150, 3150, x0 + 700, 3550, f)
        rect(msp, x0 + 900, 3150, x0 + 1450, 3550, f)
    rect(msp, 600, 4300, 1500, 7200, f)  # sofa
    rect(msp, 2000, 4600, 3100, 5500, f)  # coffee table

    for name, x0, y0, x1, y1, at in ROOMS:
        if name in WET:
            hatch(msp, [[(x0, y0), (x1, y0), (x1, y1), (x0, y1)]], "A-FLOR-PATT", "NET",
                  scale=95)
        area = (x1 - x0) * (y1 - y0) / 1e6
        m = mtext(msp, f"{name}\\P{{\\H0.7x;{area:.1f} m\\S2^;}}".replace(".", ","), at, 175,
                  layer="A-AREA-IDEN", attach=MTextEntityAlignment.MIDDLE_CENTER)
        m.set_bg_color(None, scale=1.25)

    d50 = {"dimstyle": "ISO-25-50"}
    # Running dimensions: the openings in the south and north walls, then overall.
    south = [0, 1200, 3000, 4900, 5800, 8000, 10000, W]
    for a, b in zip(south, south[1:]):
        linear(msp, (a, 0), (b, 0), base=(0, -900), **d50)
    linear(msp, (0, 0), (W, 0), base=(0, -1600), **d50)
    north = [0, 1500, 4500, 8000, 10000, W]
    for a, b in zip(north, north[1:]):
        linear(msp, (a, D), (b, D), base=(0, D + 900), **d50)
    west = [0, 3800, 5200, 7200, D]
    for a, b in zip(west, west[1:]):
        linear(msp, (0, a), (0, b), base=(-900, 0), angle=90, **d50)
    linear(msp, (0, 0), (0, D), base=(-1600, 0), angle=90, **d50)
    east = [0, 3800, 4400, 5400, 6000, D]
    for a, b in zip(east, east[1:]):
        linear(msp, (W, a), (W, b), base=(W + 900, 0), angle=90, **d50)

    msp.add_blockref("NORTH", (W + 2200, D + 600), dxfattribs={"layer": "TEXT"})
    text(msp, "GROUND FLOOR PLAN", (0, -2500), 350)
    text(msp, "SCALE 1:50   DIMENSIONS IN MILLIMETRES", (0, -2950), 175)
    text(msp, "ENTRANCE", (W + 400, 4900), 175, align=TextEntityAlignment.MIDDLE_LEFT)


def house_plan() -> ezdxf.document.Drawing:
    doc = new_drawing(HOUSE_LAYERS)
    doc.header["$LTSCALE"] = 25.0
    house(doc)
    model_view(doc, -2000, -3100, W + 2900, D + 1700)
    fit_layouts(doc, -2000, -3100, W + 2900, D + 1700, 1 / 50)
    return doc


# ---------------------------------------------------------------------------------------------
# 4: the pipe rack's cross-section elevation, at 1:50

RACK_LAYERS = (
    ("S-STEEL", 4, "Continuous", 35),
    ("S-CONC", 8, "Continuous", 35),
    ("S-GRID", 1, "CENTER2", 18),
    ("P-PROCESS", 2, "Continuous", 35),
    ("P-STEAM", 6, "Continuous", 35),
    ("P-COOLING-WATER", 140, "Continuous", 35),
    ("P-FIRE-WATER", 1, "Continuous", 35),
    ("P-UTILITY", 3, "Continuous", 35),
    ("P-INSULATION", 8, "HIDDEN2", 18),
    ("E-CABLE-TRAY", 30, "Continuous", 25),
)
SPAN = 6000.0  # column centres
TIERS = (5000.0, 7000.0)  # top of steel
COL_D, COL_TF = 300.0, 19.0  # HEB 300, seen across its flanges
BEAM_D, BEAM_TF = 400.0, 13.5  # IPE 400
SHOE = 100.0

# The pipes on each tier: x, NPS, outside diameter, layer, line number, insulation thickness.
PIPES = (
    (TIERS[0], (
        (700, 12, 323.9, "P-PROCESS", '12"-P-1001-A1A', 0),
        (1650, 8, 219.1, "P-PROCESS", '8"-P-1002-A1A', 0),
        (2550, 6, 168.3, "P-COOLING-WATER", '6"-CWS-2001-B1A', 0),
        (3350, 6, 168.3, "P-COOLING-WATER", '6"-CWR-2002-B1A', 0),
        (4250, 10, 273.1, "P-PROCESS", '10"-P-1003-A1A', 0),
        (5250, 4, 114.3, "P-FIRE-WATER", '4"-FW-3001-C1A', 0),
    )),
    (TIERS[1], (
        (800, 10, 273.1, "P-STEAM", '10"-LS-4001-D2A-H', 80),
        (1800, 3, 88.9, "P-STEAM", '3"-LC-4002-D2A-H', 40),
        (2500, 2, 60.3, "P-UTILITY", '2"-IA-5001-B1A', 0),
        (3100, 4, 114.3, "P-UTILITY", '4"-N-5002-B1A', 0),
    )),
)


def i_section_vertical(msp, x, y0, y1, d, tf, layer):
    """An I-section column seen across its flanges: outline and the flanges' inner faces."""
    rect(msp, x - d / 2, y0, x + d / 2, y1, layer)
    for fx in (x - d / 2 + tf, x + d / 2 - tf):
        msp.add_line((fx, y0), (fx, y1), dxfattribs={"layer": layer, "lineweight": 18})


def i_section_horizontal(msp, x0, x1, top, d, tf, layer):
    rect(msp, x0, top - d, x1, top, layer)
    for fy in (top - d + tf, top - tf):
        msp.add_line((x0, fy), (x1, fy), dxfattribs={"layer": layer, "lineweight": 18})


def rack_blocks(doc) -> None:
    level = doc.blocks.new("LEVEL")
    level.block.dxf.description = "Level marker, its value an attribute"
    level.add_lwpolyline([(0, 0), (-120, 200), (120, 200)], close=True, dxfattribs={"layer": "0"})
    level.add_line((0, 0), (900, 0), dxfattribs={"layer": "0"})
    level.add_attdef("LEVEL", (160, 60), "EL +0", dxfattribs={
        "layer": "0", "height": 125, "prompt": "Level"})
    grid = doc.blocks.new("GRID-BUBBLE")
    grid.block.dxf.description = "Grid line bubble, its name an attribute"
    grid.add_circle((0, 400), 400, dxfattribs={"layer": "0"})
    a = grid.add_attdef("GRID", (0, 400), "A", dxfattribs={
        "layer": "0", "height": 300, "prompt": "Grid"})
    a.set_placement((0, 400), align=TextEntityAlignment.MIDDLE_CENTER)


def pipe_rack(doc) -> None:
    msp = doc.modelspace()
    rack_blocks(doc)
    # Ground, foundations and pedestals (concrete hatched), grout and base plates.
    msp.add_line((-2200, 0), (SPAN + 2200, 0), dxfattribs={"layer": "S-CONC", "lineweight": 50})
    for x in (0.0, SPAN):
        footing = [(x - 900, -1500), (x + 900, -1500), (x + 900, -1100), (x + 350, -1100),
                   (x + 350, 300), (x - 350, 300), (x - 350, -1100), (x - 900, -1100)]
        msp.add_lwpolyline(footing, close=True, dxfattribs={"layer": "S-CONC"})
        hatch(msp, [footing], "S-CONC", "AR-CONC", scale=2.0)
        rect(msp, x - 250, 300, x + 250, 330, "S-STEEL")
        for bx in (x - 175, x + 175):
            msp.add_line((bx, 360), (bx, -600), dxfattribs={"layer": "HIDDEN"})
        i_section_vertical(msp, x, 330, TIERS[1], COL_D, COL_TF, "S-STEEL")
        msp.add_line((x, -1700), (x, TIERS[1] + 2500), dxfattribs={"layer": "S-GRID"})
    for name, x in (("A", 0.0), ("B", SPAN)):
        msp.add_blockref("GRID-BUBBLE", (x, TIERS[1] + 2500), dxfattribs={
            "layer": "S-GRID"}).add_auto_attribs({"GRID": name})

    # Beams between the columns' faces, knee braces under the lower one.
    for top in TIERS:
        i_section_horizontal(msp, COL_D / 2, SPAN - COL_D / 2, top, BEAM_D, BEAM_TF, "S-STEEL")
    lower = TIERS[0] - BEAM_D
    for x, s in ((COL_D / 2, 1), (SPAN - COL_D / 2, -1)):
        outline(msp, [(x, lower - 900), (x + s * 900, lower), (x + s * 1020, lower),
                      (x, lower - 1020)], "S-STEEL")

    # The pipes, each on a shoe, on its service's layer, its line number on a leader.
    for t, (top, pipes) in enumerate(PIPES):
        for i, (x, nps, od, layer, line, insulation) in enumerate(pipes):
            r = od / 2
            cy = top + SHOE + r + insulation
            msp.add_circle((x, cy), r, dxfattribs={"layer": layer})
            if insulation:
                msp.add_circle((x, cy), r + insulation, dxfattribs={"layer": "P-INSULATION"})
            rect(msp, x - 75, top, x + 75, top + SHOE + insulation, "S-STEEL")
            for dx, dy in ((r * 0.5, 0), (0, r * 0.5)):
                msp.add_line((x - dx - 40 * (dx > 0), cy - dy - 40 * (dy > 0)),
                             (x + dx + 40 * (dx > 0), cy + dy + 40 * (dy > 0)),
                             dxfattribs={"layer": "CENTER"})
            # Lower tier: the numbers between the tiers; upper: above the rack. Stepped down
            # from the left, so that no text runs over the leader of a pipe to its right.
            n = len(pipes) + t  # the upper tier's lowest step is the cable tray's
            step = 180 if t == 0 else 250
            base = top + 550 if t == 0 else top + 900
            land = (x + 200, base + (n - 1 - i) * step)
            leader(msp, line, (x + r * 0.7, cy + r * 0.7), land, 2.5, 50, layer="TEXT")
    # A cable tray on the upper tier.
    rect(msp, 4200, TIERS[1], 5600, TIERS[1] + 150, "E-CABLE-TRAY")
    leader(msp, "CABLE TRAY 1400x150", (5000, TIERS[1] + 150), (5200, TIERS[1] + 900), 2.5, 50,
           layer="TEXT")

    for y, label in ((0, "EL +0 HPP"), (300, "EL +300 TOG"), (TIERS[0], "EL +5000 TOS"),
                     (TIERS[1], "EL +7000 TOS")):
        msp.add_blockref("LEVEL", (-1900, y), dxfattribs={"layer": "TEXT"}).add_auto_attribs(
            {"LEVEL": label})

    d50 = {"dimstyle": "ISO-25-50"}
    linear(msp, (0, TIERS[1] + 300), (SPAN, TIERS[1] + 300), base=(0, TIERS[1] + 2150), **d50)
    for a, b in ((0, TIERS[0]), (TIERS[0], TIERS[1])):
        linear(msp, (SPAN + 150, a), (SPAN + 150, b), base=(SPAN + 1300, 0), angle=90, **d50)
    linear(msp, (SPAN - 900, -1500), (SPAN + 900, -1500), base=(0, -2000), **d50)

    text(msp, "PIPE RACK PR-01", (-2200, TIERS[1] + 4000), 350)
    text(msp, "TYPICAL SECTION   SCALE 1:50", (-2200, TIERS[1] + 3550), 175)
    mtext(
        msp,
        "SERVICES\\P"
        "P  PROCESS\\P"
        "LS  LP STEAM, INSULATED\\P"
        "LC  CONDENSATE, INSULATED\\P"
        "CWS / CWR  COOLING WATER\\P"
        "FW  FIRE WATER\\P"
        "IA  INSTRUMENT AIR\\P"
        "N  NITROGEN",
        (SPAN + 2400, 3600),
        125,
    )


def rack() -> ezdxf.document.Drawing:
    doc = new_drawing(RACK_LAYERS)
    doc.header["$LTSCALE"] = 25.0
    pipe_rack(doc)
    model_view(doc, -2600, -2400, SPAN + 5000, TIERS[1] + 4500)
    fit_layouts(doc, -2600, -2400, SPAN + 5000, TIERS[1] + 4500, 1 / 50)
    return doc


# ---------------------------------------------------------------------------------------------
# 5: the electrical single-line diagram (drawn at sheet size, millimetres)

SLD_LAYERS = (
    ("E-BUS", 1, "Continuous", 100),
    ("E-WIRE", 7, "Continuous", 35),
    ("E-EQUIPMENT", 3, "Continuous", 35),
    ("E-ATTRIBUTES", 7, "Continuous", 18),
    ("E-BOUNDARY", 8, "HIDDEN2", 18),
)
ATT_H = 2.0  # attribute text height


def sld_block(doc, name: str, description: str, tags: tuple[tuple[str, str], ...], length: float):
    """A symbol between its terminals (0, 0) and (0, -length), its attributes to its right."""
    blk = doc.blocks.new(name)
    blk.block.dxf.description = description
    for i, (tag, prompt) in enumerate(tags):
        blk.add_attdef(tag, (9, -length / 2 + (len(tags) / 2 - i - 0.8) * 3.2), "", dxfattribs={
            "layer": "0", "height": ATT_H, "prompt": prompt, "color": 256})
    return blk


def sld_blocks(doc) -> None:
    z = {"layer": "0"}
    # Circuit breaker: a square on the line.
    cb = sld_block(doc, "SLD-BREAKER", "Circuit breaker", (("TAG", "Tag"), ("RATING", "Rating")), 14)
    cb.add_line((0, 0), (0, -4), dxfattribs=z)
    cb.add_lwpolyline([(-3, -4), (3, -4), (3, -10), (-3, -10)], close=True, dxfattribs=z)
    cb.add_line((0, -10), (0, -14), dxfattribs=z)
    # Transformer: two overlapping windings.
    tr = sld_block(doc, "SLD-TRANSFORMER", "Two-winding transformer",
                   (("TAG", "Tag"), ("RATING", "Rating"), ("VOLTAGE", "Voltage ratio"),
                    ("VECTOR", "Vector group")), 26)
    tr.add_line((0, 0), (0, -3), dxfattribs=z)
    tr.add_circle((0, -9), 6, dxfattribs=z)
    tr.add_circle((0, -17), 6, dxfattribs=z)
    tr.add_line((0, -23), (0, -26), dxfattribs=z)
    # Rotating machines: a circle with its letter.
    for name, letter, desc, tags in (
        ("SLD-MOTOR", "M", "Motor", (("TAG", "Tag"), ("DUTY", "Duty"), ("RATING", "Rating"))),
        ("SLD-GENERATOR", "G", "Generator", (("TAG", "Tag"), ("RATING", "Rating"))),
    ):
        m = sld_block(doc, name, desc, tags, 16)
        m.add_line((0, 0), (0, -4), dxfattribs=z)
        m.add_circle((0, -10), 6, dxfattribs=z)
        t = m.add_text(letter, height=5, dxfattribs=z)
        t.set_placement((0, -10), align=TextEntityAlignment.MIDDLE_CENTER)
    # A distribution board or MCC fed from the bus.
    db = sld_block(doc, "SLD-BOARD", "Distribution board",
                   (("TAG", "Tag"), ("DUTY", "Duty"), ("LOAD", "Connected load")), 14)
    db.add_line((0, 0), (0, -4), dxfattribs=z)
    db.add_lwpolyline([(-6, -4), (6, -4), (6, -14), (-6, -14)], close=True, dxfattribs=z)
    db.add_line((-6, -14), (6, -4), dxfattribs=z)
    # Capacitor bank.
    cap = sld_block(doc, "SLD-CAPACITOR", "Power factor correction capacitor bank",
                    (("TAG", "Tag"), ("RATING", "Rating")), 12)
    cap.add_line((0, 0), (0, -5), dxfattribs=z)
    cap.add_line((-5, -5), (5, -5), dxfattribs=z)
    cap.add_line((-5, -7), (5, -7), dxfattribs=z)
    cap.add_line((0, -7), (0, -12), dxfattribs=z)
    # The utility's supply.
    grid = sld_block(doc, "SLD-SUPPLY", "Utility supply", (("TAG", "Tag"), ("RATING", "Fault level")), 14)
    grid.add_circle((0, 6), 6, dxfattribs=z)
    grid.add_spline([(-4, 6), (-2, 9), (0, 6), (2, 3), (4, 6)], dxfattribs=z)
    grid.add_line((0, 0), (0, -14), dxfattribs=z)


def insert(msp, block: str, at, values: dict, layer: str = "E-EQUIPMENT"):
    ref = msp.add_blockref(block, at, dxfattribs={"layer": layer})
    ref.add_auto_attribs(values)
    for attrib in ref.attribs:
        attrib.dxf.layer = "E-ATTRIBUTES"
    return ref


def wire(msp, *pts) -> None:
    msp.add_lwpolyline(pts, dxfattribs={"layer": "E-WIRE"})


def single_line(doc) -> None:
    msp = doc.modelspace()
    sld_blocks(doc)
    hv, lv = 200.0, 110.0  # the busbars' heights
    # 11 kV: the utility's supply, its incomer and the transformer feeder.
    insert(msp, "SLD-SUPPLY", (160, 252), {"TAG": "UTILITY 11 kV", "RATING": "25 kA, 3 s"})
    insert(msp, "SLD-BREAKER", (160, 228), {"TAG": "Q0", "RATING": "630 A"})
    wire(msp, (160, 238), (160, 228))
    wire(msp, (160, 214), (160, hv))
    msp.add_lwpolyline([(110, hv), (240, hv)], dxfattribs={"layer": "E-BUS", "const_width": 1.2})
    text(msp, "HV SWITCHBOARD HVS-1  11 kV, 630 A, 25 kA", (112, hv + 3), 2.5)
    insert(msp, "SLD-BREAKER", (160, 192), {"TAG": "Q1", "RATING": "200 A"})
    wire(msp, (160, hv), (160, 192))
    insert(msp, "SLD-TRANSFORMER", (160, 172), {
        "TAG": "TR-1", "RATING": "1600 kVA", "VOLTAGE": "11 / 0,415 kV", "VECTOR": "Dyn11, 6 %"})
    wire(msp, (160, 178), (160, 172))
    insert(msp, "SLD-BREAKER", (160, 138), {"TAG": "Q2", "RATING": "2500 A"})
    wire(msp, (160, 146), (160, 138))
    wire(msp, (160, 124), (160, lv))
    # The standby generator on the 415 V board.
    insert(msp, "SLD-GENERATOR", (300, 172), {"TAG": "G-1", "RATING": "500 kVA, 0,415 kV"})
    insert(msp, "SLD-BREAKER", (300, 138), {"TAG": "Q3", "RATING": "800 A"})
    wire(msp, (300, 156), (300, 138))
    wire(msp, (300, 124), (300, lv))

    msp.add_lwpolyline([(20, lv), (340, lv)], dxfattribs={"layer": "E-BUS", "const_width": 1.2})
    text(msp, "LV SWITCHBOARD LVS-1  415 V, 3 PH + N, 50 Hz, 2500 A, 50 kA", (22, lv + 3), 2.5)

    feeders = (
        ("SLD-MOTOR", {"TAG": "M-101A", "DUTY": "PUMP P-101A", "RATING": "55 kW"}, "Q11", "125 A"),
        ("SLD-MOTOR", {"TAG": "M-101B", "DUTY": "PUMP P-101B", "RATING": "55 kW"}, "Q12", "125 A"),
        ("SLD-BOARD", {"TAG": "MCC-1", "DUTY": "PROCESS MCC", "LOAD": "250 kW"}, "Q13", "630 A"),
        ("SLD-BOARD", {"TAG": "LDB-1", "DUTY": "LIGHTING", "LOAD": "60 kW"}, "Q14", "160 A"),
        ("SLD-BOARD", {"TAG": "HVAC-1", "DUTY": "HVAC", "LOAD": "120 kW"}, "Q15", "250 A"),
        ("SLD-CAPACITOR", {"TAG": "C-1", "RATING": "300 kVAr"}, "Q16", "630 A"),
    )
    for i, (block, values, q, rating) in enumerate(feeders):
        x = 40 + i * 52
        insert(msp, "SLD-BREAKER", (x, lv - 8), {"TAG": q, "RATING": rating})
        wire(msp, (x, lv), (x, lv - 8))
        wire(msp, (x, lv - 22), (x, lv - 34))
        insert(msp, block, (x, lv - 34), values)
    # The LV board's boundary and a spare way.
    msp.add_lwpolyline([(14, lv + 10), (346, lv + 10), (346, lv - 26), (14, lv - 26)], close=True,
                       dxfattribs={"layer": "E-BOUNDARY"})
    text(msp, "SINGLE-LINE DIAGRAM", (20, 290), 7.0)
    text(msp, "PLANT POWER DISTRIBUTION, 11 kV / 415 V", (20, 280), 3.5)
    mtext(
        msp,
        "NOTES\\P"
        "1. BREAKER RATINGS ARE FRAME SIZES.\\P"
        "2. G-1 STARTS ON LOSS OF THE UTILITY SUPPLY; Q2 AND Q3 ARE INTERLOCKED.\\P"
        "3. ALL TAGS AND RATINGS ARE BLOCK ATTRIBUTES (EDIT WITH ATTEDIT).",
        (20, 50),
        2.5,
        width=230,
    )


def single_line_diagram() -> ezdxf.document.Drawing:
    doc = new_drawing(SLD_LAYERS)
    single_line(doc)
    model_view(doc, 10, 30, 360, 298)
    fit_layouts(doc, 10, 30, 360, 298, 1.0)
    return doc


# ---------------------------------------------------------------------------------------------


def save(doc, name: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    # The arrow block ezdxf made for the dimensions, which their SOLIDs replaced (linear()).
    if "_CLOSEDFILLED" in doc.blocks:
        doc.blocks.delete_block("_CLOSEDFILLED", safe=False)
    # ezdxf rotates a hatch pattern line's base point (0, 0) to -0.0, which Triya writes back as
    # 0: a value of exactly -0.0 is written as 0.0 so the round trip has nothing to report.
    stream = io.StringIO()
    doc.write(stream)
    body = "\n".join("0.0" if line == "-0.0" else line for line in stream.getvalue().split("\n"))
    (OUT / name).write_text(body, encoding=doc.output_encoding, errors="dxfreplace")
    print(f"wrote {OUT / name}")


DRAWINGS = {
    "flanged-shaft.dxf": flanged_shaft,
    "pressure-vessel.dxf": pressure_vessel,
    "house-plan.dxf": house_plan,
    "pipe-rack.dxf": rack,
    "single-line.dxf": single_line_diagram,
    "shaft-sheet.dxf": shaft_sheet,
}


def pin_hash_seed() -> None:
    """ezdxf orders some OBJECTS (the layouts' placeholders) by set iteration, so the bytes depend
    on string hashing. Run again with PYTHONHASHSEED=0, which `-I` would ignore."""
    if os.environ.get("TRIYA_HASH_SEED") == "0":
        return
    env = {"PATH": os.environ.get("PATH", ""), "PYTHONHASHSEED": "0", "TRIYA_HASH_SEED": "0"}
    os.execve(sys.executable, [sys.executable, "-P", "-s", __file__], env)


def main() -> int:
    pin_hash_seed()
    if ezdxf.__version__ != "1.4.5":
        print(f"expected ezdxf 1.4.5 (scripts/dxf-audit/requirements.txt), got {ezdxf.__version__}")
        return 1
    ezdxf.options.write_fixed_meta_data_for_testing = True
    for name, make in DRAWINGS.items():
        save(make(), name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
