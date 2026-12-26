"""Saint Louis Zoo, from OpenStreetMap to the viewer.

Reads  data/raw/zoo/osm.json   everything OpenStreetMap has in the zoo box (Overpass, `out geom`)
       data/raw/zoo/naip.jpg   USGS NAIP aerial of the same box (roof colours only)
       data/derived/lidar/     measured building heights
Writes viewer/landmarks/zoo-map.js: walls, fences, ponds, buildings, animal yards, parking stalls and gates, in the
zoo's own metres (u east, v north from local -8640, 900). Yards are the closed spaces between mapped walls, fences,
buildings and paths around each mapped animal marker. Nothing here is drawn by eye."""
import glob, json, math
from collections import Counter
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.spatial import Delaunay
from shapely import LineString, MultiPolygon, Point, Polygon, STRtree, prepare, contains_xy
from shapely.ops import unary_union, linemerge, polygonize
ROOT = Path(__file__).resolve().parents[1]
KX, KY, U0, V0 = 111320 * math.cos(math.radians(38.627)), 110950, 8640, -900
BOX = (-480, -332, 520, 280)
E = json.load(open(ROOT / "data/raw/zoo/osm.json"))["elements"]
uv = lambda g: [((p["lon"] + 90.191) * KX + U0, (p["lat"] - 38.627) * KY + V0) for p in g if p]
def rings(e):
    if e["type"] == "way": g = uv(e["geometry"]); return [Polygon(g).buffer(0)] if len(g) > 3 and g[0] == g[-1] else []
    if e["type"] != "relation": return []
    L = lambda role: [Polygon(p) for p in polygonize(unary_union([LineString(uv(m["geometry"])) for m in e["members"] if m["type"] == "way" and m["role"] == role and len(m.get("geometry") or []) > 1]))] if any(m["role"] == role for m in e["members"]) else []
    outer, inner = L("outer"), L("inner")
    if not outer: return []
    p = unary_union(outer); p = p.difference(unary_union(inner)) if inner else p
    return list(p.geoms) if isinstance(p, MultiPolygon) else [p]
def inbox(g): c = g.centroid; return BOX[0] < c.x < BOX[2] and BOX[1] < c.y < BOX[3]
r1 = lambda P: [[round(float(x), 1), round(float(y), 1)] for x, y in P]
ring = lambda p, t=.15: r1(p.simplify(t).exterior.coords[:-1])

# ---------- the aerial: the server widens the box to square degrees, so scale from the centre ----------
im = Image.open(ROOT / "data/raw/zoo/naip.jpg").convert("RGB"); A = np.asarray(im); W, H = im.size
MX = 1040 / W; MY = MX / KX * KY
px = lambda u, v: (W / 2 + (u - 20) / MX, H / 2 + (-65 - v) / MY)
def colour(p):
    x0, y0, x1, y1 = p.bounds; pts = [(x, y) for x in np.arange(x0, x1, .7) for y in np.arange(y0, y1, .7)]; q = p.buffer(-.6); q = p if q.is_empty else q
    c = [A[int(b), int(a)] for a, b in (px(*t) for t in pts if q.contains(Point(t))) if 0 <= a < W and 0 <= b < H]
    return [int(v) for v in np.median(c, axis=0)] if c else None

lid = {}
for f in glob.glob(str(ROOT / "data/derived/lidar/77*_-141*.json")): lid.update(json.load(open(f)).get("buildings", {}))
def heights(k):
    r = lid.get(k) or lid.get(k + ".0") or {}
    if r.get("t") == "surface": d = np.array(r["dm"]) / 10; d = d[d > 1.8]; return [round(float(np.percentile(d, q)), 1) for q in (25, 90)] if len(d) > 5 else None
    if r.get("t") == "levels" and r.get("layers"): return [r["layers"][0]["top"], r["layers"][-1]["top"]]
    return None

walls, ponds, sand, rock, blds, gates, animals, parks, aisles, block, posts = [], [], [], [], [], [], [], [], [], [], []
known = json.load(open(ROOT / "data/city/water.json"))["water"]; known = [Polygon([(x + U0, y + V0) for x, y in w["outer"]]).buffer(0) for w in known if len(w["outer"]) > 3]
zoo_edge = None
for e in E:
    t = e.get("tags", {})
    if e["type"] == "node":
        u, v = uv([e])[0]
        if not (BOX[0] < u < BOX[2] and BOX[1] < v < BOX[3]): continue
        if t.get("attraction") == "animal" or t.get("animal"): animals.append([t.get("animal") or t.get("name") or "", u, v])
        if t.get("barrier") in ("gate", "lift_gate"): gates.append([round(u, 1), round(v, 1)])
        if t.get("amenity") == "bench" or t.get("highway") == "street_lamp": posts.append(["b" if t.get("amenity") else "l", round(u, 1), round(v, 1)])
        continue
    R = rings(e); b = t.get("barrier")
    if b in ("retaining_wall", "wall", "fence", "hedge", "guard_rail") :
        for g in ([e["geometry"]] if e["type"] == "way" else [m["geometry"] for m in e["members"] if m.get("geometry")]):
            L = uv(g)
            if len(L) < 2: continue
            L = LineString(L)
            if not inbox(L): continue
            S = L.simplify(.12); walls.append(["x" if t.get("material") == "glass" else "c" if b == "retaining_wall" and t.get("material") == "concrete" else {"retaining_wall": "r", "wall": "w", "fence": "f", "hedge": "h", "guard_rail": "g"}[b], r1(S.coords)]); block.append(L.buffer(.45))
    for p in R:
        if not inbox(p) or p.area < 1: continue
        k = f"{e['type'][0]}{e['id']}"
        if t.get("natural") == "water" and not any(w.intersection(p).area > .5 * p.area for w in known): ponds.append(ring(p, .1))
        if t.get("natural") == "sand": sand.append(p)
        if t.get("natural") == "bare_rock" and p.area > 3: rock.append(p)
        if "building" in t and t["building"] != "no" and t.get("name") != "World's Fair Pavilion":
            if k == "r20445375": p = p.difference(Point(-103.7, -7.5).buffer(9.9)); p = max(p.geoms, key=lambda q: q.area) if isinstance(p, MultiPolygon) else p   # the butterfly dome is modelled apart
            blds.append([k, p, t]); block.append(p.buffer(.3))
        if t.get("amenity") == "parking": parks.append([t.get("name", ""), p])
        if t.get("highway") in ("pedestrian", "footway") and t.get("area") == "yes" or t.get("area:highway"): block.append(p.buffer(.1))
    if t.get("highway") and e["type"] == "way" and not R:
        L = LineString(uv(e["geometry"])) if len(e["geometry"]) > 1 else None
        if L is None: continue
        if t.get("service") == "parking_aisle" or t["highway"] == "service": aisles.append(L)
        block.append(L.buffer({"footway": 1.2, "path": 1, "steps": 1.2, "pedestrian": 2, "service": 2.5}.get(t["highway"], 3)))
    if t.get("railway") == "miniature" and e["type"] == "way": block.append(LineString(uv(e["geometry"])).buffer(1))

# ---------- animal yards ----------
free = Polygon([(BOX[0], BOX[1]), (BOX[2], BOX[1]), (BOX[2], BOX[3]), (BOX[0], BOX[3])]).difference(unary_union(block)).buffer(-.2).buffer(.2)
named = unary_union([p for e in E if e["type"] == "way" and e.get("tags", {}).get("attraction") == "animal" and "building" not in e["tags"] and "Canopy" not in e["tags"].get("name", "") for p in rings(e)])
parts = lambda g: [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon"]   # yards mapped as areas keep their own outline
faces = [f for f in parts(free.intersection(named)) + parts(free.difference(named)) if f.area > 12]; tree = STRtree(faces); yards = {}
water = unary_union(known + [Polygon(p).buffer(0) for p in ponds])
for name, u, v in animals:
    p = Point(u, v); i = tree.nearest(p); f = faces[i]
    if f.distance(p) > 6: print("no yard near", name, round(u), round(v)); continue
    yards.setdefault(i, []).append([name, round(u, 1), round(v, 1)])
def mesh(f, step=3.2):
    f = f.simplify(.25); B = []
    for r in [f.exterior, *f.interiors]: n = max(8, int(r.length / step)); B += [r.interpolate(j / n, normalized=True).coords[0] for j in range(n)] + list(r.coords[:-1])
    x0, y0, x1, y1 = f.bounds; g = [(x, y) for i, x in enumerate(np.arange(x0, x1, step)) for y in np.arange(y0 + (i % 2) * step / 2, y1, step)]; q = f.buffer(-step * .45)
    P = np.unique(np.round(np.array(B + [t for t in g if q.contains(Point(t))]), 1), axis=0); D = Delaunay(P); c = P[D.simplices].mean(1); ok = contains_xy(f.buffer(.05), c[:, 0], c[:, 1])
    return P.tolist(), D.simplices[ok].tolist()
rng = np.random.default_rng(4); Y = []
def spots(f, n):
    q = f.difference(water).buffer(-2); q = q if not q.is_empty else f.buffer(-.8); q = f if q.is_empty else q; x0, y0, x1, y1 = q.bounds; out = []
    for _ in range(4000):
        a, b = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if q.contains(Point(a, b)) and all(math.hypot(a - c, b - d) > 2.4 for c, d in out): out.append((a, b))
        if len(out) >= n: break
    return r1(out)
for i, who in yards.items():
    f = faces[i]; big = "Observation" in who[0][0] or f.area > (9000 if who[0][1] > 210 else 3200); g = Point(who[0][1], who[0][2]).buffer(9).intersection(f) if big else f
    if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda x: x.area)
    P, T = ([], []) if big else mesh(g); Y.append({"who": who, "area": round(f.area), "big": big, "p": P, "t": T, "at": spots(g, 14)})

# ---------- parking stalls beside mapped aisles ----------
stalls = []; lots = [p for n, p in parks if p.area > 1500]; taken = []
for name, lot in parks:
    if lot.area < 700: continue
    inner = lot.buffer(-.3)
    for L in aisles:
        c = L.intersection(lot)
        for s in (c.geoms if hasattr(c, "geoms") else [c]):
            if s.is_empty or s.length < 12 or s.geom_type != "LineString": continue
            for side in (-1, 1):
                d = 2.2
                while d < s.length - 2.2:
                    a, b = s.interpolate(d - .5), s.interpolate(d + .5); h = math.atan2(b.y - a.y, b.x - a.x); m = s.interpolate(d); x, y = m.x - math.sin(h) * side * 5.7, m.y + math.cos(h) * side * 5.7
                    cs, sn = math.cos(h), math.sin(h); box = Polygon([(x + cs * i - sn * j, y + sn * i + cs * j) for i, j in ((-1.25, -2.4), (1.25, -2.4), (1.25, 2.4), (-1.25, 2.4))])
                    if inner.contains(box) and not any(o.intersects(box) for o in taken[-400:]) and all(q.distance(box) > 2 for q in aisles if q is not L and q.distance(box) < 3): stalls.append([round(x, 1), round(y, 1), round(math.degrees(h)) + 90]); taken.append(box)
                    d += 2.75
# ---------- buildings ----------
B = []
for k, p, t in blds:
    c = colour(p); kind = "roof" if t["building"] == "roof" or t.get("shelter_type") in ("pergola", "picnic_shelter") else "kiosk" if t["building"] in ("kiosk", "kisok") or p.area < 30 else "b"
    B.append([k, kind, t.get("name", ""), heights(k), "#%02x%02x%02x" % tuple(c) if c else None, ring(p, .3)])
tri = []
for p in sand: P, T = mesh(p, 4); tri.append([P, T])
ROCKS = []
for p in rock:   # facets that climb away from the mapped edge
    P, T = mesh(p, 1.5 if p.area < 120 else 2.3); c = p.centroid; top = .7 if c.y < -100 and c.x < 60 else min(4.6, .8 + math.sqrt(p.area) * .3); ROCKS.append([P, T, [round(float(min(top, p.exterior.distance(Point(q)) * 1.25) * rng.uniform(.6, 1.25)), 2) if p.exterior.distance(Point(q)) > .15 else 0 for q in P]])
# Paths and plazas the map tags as asphalt (the viewer draws every other path as concrete).
AS = []
for e in E:
    t = e.get("tags", {})
    if t.get("highway") not in ("footway", "pedestrian", "path", "service") or t.get("surface") not in ("asphalt", "paved") or t.get("bridge") or t.get("layer") == "1": continue
    R = rings(e)
    if R and (t["highway"] == "pedestrian" or t.get("area") == "yes"): AS += R
    elif e["type"] == "way" and len(e["geometry"]) > 1 and t["highway"] != "service": AS.append(LineString(uv(e["geometry"])).buffer(1.55, cap_style=2))
hall = unary_union([p for _, p, _ in blds] + [Polygon(p).buffer(0) for p in ponds])
AS = unary_union([a for a in AS if inbox(a)]).difference(hall).buffer(.02).simplify(.12)
PATHS = [mesh(a, 3.4) for a in (AS.geoms if hasattr(AS, "geoms") else [AS]) if a.area > 6]
out = {"paths": PATHS, "walls": walls, "ponds": ponds, "sand": tri, "rock": ROCKS, "yards": Y, "gates": gates, "posts": posts, "buildings": B}
js = "// Made by scripts/zoo.py from OpenStreetMap (ODbL, (c) OpenStreetMap contributors), lidar heights and NAIP roof colours. Do not edit.\n" + "\n".join(f"export const {k.upper()} = {json.dumps(v, separators=(',', ':'), ensure_ascii=False)};" for k, v in out.items()) + "\n"
(ROOT / "viewer/landmarks/zoo-map.js").write_text(js)
# Parked cars and painted stalls go to the city data, by map cell.
S = {}
for x, y, h in stalls:
    X, Y_ = x - U0, y - V0; S.setdefault(f"{math.floor((Y_ / KY + 38.627) / .005)}_{math.floor((X / KX - 90.191) / .0064)}", []).append([round(X, 1), round(Y_, 1), h])
(ROOT / "data/city/stalls.json").write_text(json.dumps({"license": "ODbL, (c) OpenStreetMap contributors", "note": "Stall places are laid out by rule beside mapped aisles", "stalls": S}, separators=(",", ":")))
print(len(js) // 1024, "kB", {k: len(v) for k, v in out.items()}, len(stalls), "stalls; parks", [(n, round(p.area)) for n, p in parks]); print([(y["who"][0][0] or "?", y["area"]) for y in Y])
if __name__ == "__main__":
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    for y in Y:
        for a, b, c in y["t"]: d.polygon([px(*y["p"][q]) for q in (a, b, c)], outline=(255, 90, 200))
    for k, L in walls: d.line([px(*q) for q in L], fill={"r": (255, 50, 50), "w": (255, 170, 0), "f": (0, 230, 255)}.get(k, (0, 255, 0)), width=2)
    for b in B: d.line([px(*q) for q in b[5] + b[5][:1]], fill=(255, 255, 0), width=2)
    for x, y, h in stalls: q = px(x, y); d.rectangle((q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3), outline=(255, 255, 255))
    for y in Y:
        for n, u, v in y["who"]: d.text(px(u, v), n[:16] or "?", fill=(255, 255, 255))
    im.save("/tmp/zoo_check.jpg", quality=85)

# Two mapped footbridges have models of their own; a third is only a ramp on the ground. (Run after city.py, which writes raised.json.)
OWN, FLAT = {1416872738, 73755690, 1416159085}, {1331876916}
for f in (ROOT / "data/derived/roads").glob("77*_*.json"):
    d = json.load(open(f)); n = len(d["roads"]); d["roads"] = [r for r in d["roads"] if r["id"] not in OWN | FLAT]
    if len(d["roads"]) < n: json.dump(d, open(f, "w"), separators=(",", ":"))
f = ROOT / "data/city/raised.json"; f.write_text(json.dumps(sorted((set(json.load(open(f))) | OWN) - FLAT)))
