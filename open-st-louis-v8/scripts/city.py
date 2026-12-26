"""Put the per-area results together as one city the viewer can stream.

  python scripts/city.py

Writes data/city.json (what is available), data/city/lots/<cell>.json (parking lots), data/city/water.json,
data/city/raised.json (roads drawn from data/derived/roads instead of flat) and data/city/far.bin.gz: every building
as a plain block (outline to about 1.2 m, height from lidar where measured), shown until its cell loads in detail.
"""
import datetime, gzip, json, math, pathlib, re, struct, sys
import numpy as np, shapely
from shapely.geometry import Polygon, box
import geo
from geo import DX, DY, KX, KY, LAT0, LON0, assemble

ROOT = pathlib.Path(__file__).resolve().parent.parent; D = ROOT / "data"
load = lambda p, d=None: json.loads(p.read_text()) if p.exists() else d
plan = load(D / "city-plan.json"); G = load(D / "city/ground.json")
CELLS = [c for c in plan["cells"] if (D / "tiles" / f"{c}.json").exists() and (D / "derived/lidar" / f"{c}.json").exists()]


def cellbox(i, j): s, w, n, e = geo.cell_box(i, j); return box((w - LON0) * KX, (s - LAT0) * KY, (e - LON0) * KX, (n - LAT0) * KY)


def sources():
    """Which ground file covers each cell: named areas first, then blocks."""
    out = {}
    for f in sorted((D / "derived/ground").glob("*.json"), key=lambda p: p.stem.startswith("b_")):
        a = f.stem
        if a in geo.AREAS: _, I, J = geo.AREAS[a]
        elif a.startswith("b_"): b = [int(v) for v in a[2:].split("_")]; I, J = range(b[0], b[0] + b[2]), range(b[1], b[1] + b[3])
        else: continue
        for i in I:
            for j in J: out.setdefault((i, j), a)
    return out


def shapes():
    src, data, levels, water, polys = sources(), {}, np.array(G["waters"]), [], {}
    (D / "city/lots").mkdir(exist_ok=True); r = lambda c: [[round(x, 1), round(y, 1)] for x, y in c.coords[:-1]]
    parts = lambda g: [{"outer": r(q.exterior), "holes": [r(h) for h in q.interiors]} for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 12]
    for (i, j), a in src.items():
        if a not in data:
            d = load(D / "derived/ground" / f"{a}.json"); P = lambda q: Polygon(q["outer"], q.get("holes") or []).buffer(0); data[a] = ([(q["name"] or "", P(q)) for q in d["water"]], [P(q) for q in d["parking"]])
        B = cellbox(i, j)
        for name, p in data[a][0]:
            if not p.intersects(B): continue
            if "River" in name: lv = None
            else: c = p.representative_point(); k = np.hypot(levels[:, 0] - c.x, levels[:, 1] - c.y).argmin(); lv = float(levels[k, 2])
            for q in parts(p.intersection(B)): water.append({"name": name, "level": lv, **q})
        lots = [q for p in data[a][1] if p.intersects(B) for q in parts(p.intersection(B))]
        if lots: (D / "city/lots" / f"{i}_{j}.json").write_text(json.dumps(lots, separators=(",", ":")))
    (D / "city/water.json").write_text(json.dumps({"license": "ODbL, (c) OpenStreetMap contributors", "water": water}, separators=(",", ":"))); print(len(water), "water pieces")
    ids = sorted({v for f in (D / "derived/roads").glob("ids-*.json") for v in load(f)}); (D / "city/raised.json").write_text(json.dumps(ids)); print(len(ids), "raised roads")


KIND = {"house": 0, "detached": 0, "residential": 0, "apartments": 1, "garage": 2, "garages": 2, "industrial": 3, "warehouse": 3, "commercial": 4, "retail": 4, "office": 5, "church": 6, "school": 1, "university": 6, "hospital": 5, "hotel": 5, "public": 6, "civic": 6}


def far():
    marks = set(re.findall(r"['\"]([wr]\d+(?:\.\d+)?)['\"]", "\n".join(p.read_text() for p in (ROOT / "viewer/landmarks").glob("*.js")))); buf, trees, total = bytearray(), bytearray(), 0
    xy = lambda g: [((p[1] if isinstance(p, list) else p["lon"]), (p[0] if isinstance(p, list) else p["lat"])) for p in g]
    for c in CELLS:
        i, j = map(int, c.split("_")); els = load(D / "tiles" / f"{c}.json")["elements"] + (load(D / "derived/footprints" / f"{c}.json", {}) or {}).get("elements", []); L = load(D / "derived/lidar" / f"{c}.json")["buildings"]
        x0, y0 = (j * DX - LON0) * KX, (i * DY - LAT0) * KY; rec = []
        def put(ring, z0, z1, k):
            p = Polygon(ring).buffer(0)
            for q in getattr(p, "geoms", [p]):
                if q.area < 42 or z1 - z0 < 2.2: continue
                q = shapely.geometry.polygon.orient(q.simplify(1.2)); v = [(round((x - x0) * 10), round((y - y0) * 10)) for x, y in q.exterior.coords[:-1]]
                if 3 <= len(v) <= 120 and all(-30000 < a < 30000 and -30000 < b < 30000 for a, b in v): rec.append((len(v), k, round(z0 * 10), round(z1 * 10), v))
        for e in els:
            t = e.get("tags") or {}; b = t.get("building")
            if not b or b in ("no", "roof") or "gateway arch" in t.get("name", "").lower(): continue
            rings = [(f"w{e['id']}", xy(e.get("geometry", [])))] if e["type"] == "way" else [(f"r{e['id']}.{n}", [(q[1], q[0]) for q in g]) for n, g in enumerate(assemble([[(p[0], p[1]) for p in m["geometry"]] for m in e.get("members", []) if m.get("role") != "inner" and m.get("geometry")]))]
            for key, g in rings:
                if len(g) < 4 or key in marks: continue
                if (math.floor(g[0][1] / DY + 1e-9), math.floor(g[0][0] / DX + 1e-9)) != (i, j): continue
                P = [((lo - LON0) * KX, (la - LAT0) * KY) for lo, la in g]; r = L.get(key); area = abs(Polygon(P).area) if len(P) > 3 else 0
                h = re.match(r"[\d.]+", str(t.get("height", ""))); lev = re.match(r"\d+", str(t.get("building:levels", ""))); tall = float(h[0]) if h else 3.3 * int(lev[0]) if lev else 6
                k = KIND.get(b, 5 if tall > 24 or (r or {}).get("h", 0) > 24 else 4 if area > 700 else 0 if area > 60 else 2)
                if r and r["t"] == "absent": r = None
                if not r: put(P, 0, tall, k)
                elif r["t"] == "levels":
                    z = 0
                    for l in r["layers"]:
                        for s in l.get("rings") or [[P]]: put(s[0], z, l["top"], k)
                        z = l["top"]
                else: put(P, 0, (r["h"] + r.get("eave", r["h"])) / 2 if r["h"] < 25 else float(np.median(np.array(r["dm"])) / 10), k)
        T = (load(D / "derived/trees" / f"{c}.json", {}) or {}).get("trees_x_y_height", [])[:170]; trees += struct.pack("<hhh", i, j, len(T)) + b"".join(struct.pack("<hhh", round((x - x0) * 10), round((y - y0) * 10), round(h * 10)) for x, y, h in T)
        buf += struct.pack("<hhh", i, j, len(rec)); total += len(rec)
        for n, k, a, b, v in rec: buf += struct.pack(f"<hhhh{2 * n}h", n, k, a, b, *[q for p in v for q in p])
    z = gzip.compress(bytes(buf), 9); (D / "city/far.bin.gz").write_bytes(z); (D / "city/far-trees.bin.gz").write_bytes(gzip.compress(bytes(trees), 9)); print(total, "far blocks", len(z) // 1000, "kB")


def index():
    p = load(D / "pilot.json"); flown = sorted({x for a in p["areas"] for x in a["imagery"].get("flown", [])}) if "areas" in p else p["imagery"]["flown"]
    (D / "city.json").write_text(json.dumps({"name": "St. Louis", "made": datetime.date.today().isoformat(), "lidar": p["lidar"], "ground": "city/ground.json", "cells": CELLS, "aerial": [c for c in CELLS if (D / "city/aerial" / f"{c}.jpg").exists()], "lots": sorted(q.stem for q in (D / "city/lots").glob("*.json")), "aerial_px": 640,
        "imagery": {"credit": "Aerial imagery: USGS The National Map, USDA NAIP (public domain)", "flown": [flown[0], flown[-1]]}}, separators=(",", ":"))); print(len(CELLS), "cells of", len(plan["cells"]))


if __name__ == "__main__":
    for f in sys.argv[1:] or ["shapes", "far", "index"]: globals()[f]()
