"""Measure building heights and roof shapes for the pilot from USGS 3DEP lidar.

  pip install -r scripts/requirements.txt
  python scripts/lidar.py --list        # datasets that cover the pilot
  python scripts/lidar.py               # newest dataset that covers it well
  python scripts/lidar.py --source URL  # one dataset folder (the one holding ept.json)

Needs snapshot tiles first (scripts/tiles.py pilot).

Method
  1. Read every point in the pilot from the public EPT copy (LAZ files kept in data/raw/lidar/, git-ignored).
  2. Surface = highest FIRST return in each 1 m square, noise classes left out, 3x3 median.
     Ground = class 2 returns.
  3. Slide the point cloud up to 4 m to line it up with the OpenStreetMap footprints, and record the shift.
  4. Per building: height above the median ground in a ring around the footprint, then one of
       levels   flat roofs at one or more heights (towers on podiums, penthouses, light wells)
       surface  anything else (domes, vaults, pitched roofs, stadium bowls): the lidar surface itself
       absent   lidar sees no building there (usually built after the flight): the viewer keeps OSM values
Writes data/derived/lidar/<cell>.json, data/derived/lidar/manifest.json and evidence/lidar-3dep.json.
"""
import argparse, concurrent.futures as cf, datetime, json, math, pathlib, re, sys, time, zlib, urllib.parse, urllib.request
import numpy as np
import shapely
from scipy import ndimage as nd
from shapely.geometry import LineString, Polygon
from geo import AREA, KX, KY, LAT0, LON0, PILOT_BOX, PILOT_CELLS, assemble, cell_of, rings_of

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUCKET = "https://usgs-lidar-public.s3.amazonaws.com/"
PREFIXES = ["MO_", "USGS_LPC_MO", "IL_", "USGS_LPC_IL", "St", "Saint", "ST_"]
R3857 = 6378137.0
NOISE = (7, 18)
# Gateway Arch: published height, and the position used in viewer/main.js. Used only to check units.
ARCH_TOP, ARCH_LATLON = 192.02, (38.62461, -90.18497)
MANIFEST = "manifest.json" if AREA == "downtown" else f"manifest-{AREA}.json"


def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "open-st-louis/0.5"}), timeout=120).read()
        except Exception as e:
            if k == tries - 1 or getattr(e, "code", 0) in (403, 404): raise
            time.sleep(4 * 2 ** k)
merc = lambda lat, lon: (math.radians(lon) * R3857, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R3857)


def to_local(x, y):
    lon, lat = np.degrees(x / R3857), np.degrees(np.arctan(np.sinh(y / R3857)))
    return (lon - LON0) * KX, (lat - LAT0) * KY


# ---------- finding and reading the point cloud ----------
class Ept:
    def __init__(self, base):
        self.base = base.rstrip("/") + "/"
        self.name = urllib.parse.unquote(self.base.rstrip("/").split("/")[-1])
        self.info = json.loads(get(self.base + "ept.json"))
        srs = self.info.get("srs", {})
        if str(srs.get("horizontal")) not in ("3857", "900913") and "3857" not in srs.get("wkt", ""):
            raise ValueError(f"{self.name}: expected Web Mercator, got {srs.get('horizontal')}")
        if self.info.get("dataType") != "laszip": raise ValueError(f"{self.name}: data type {self.info.get('dataType')} not supported")
        years = re.findall(r"(?<!\d)(?:19|20)\d\d(?!\d)", self.name)
        self.year = max(map(int, years)) if years else 0

    def box(self, key):
        d, x, y, z = key; b = self.info["bounds"]; s = (b[3] - b[0]) / 2 ** d
        return b[0] + x * s, b[1] + y * s, b[0] + (x + 1) * s, b[1] + (y + 1) * s

    def nodes(self, target, max_depth=99):
        """Node keys touching the target box, reading only the hierarchy pages needed."""
        pages, out = {}, []
        def page(k):
            if k not in pages: pages[k] = json.loads(get(f"{self.base}ept-hierarchy/{k}.json"))
            return pages[k]
        stack = [((0, 0, 0, 0), page("0-0-0-0"))]
        while stack:
            key, pg = stack.pop(); k = "-".join(map(str, key)); n = pg.get(k, 0)
            if n == -1: pg = page(k); n = pg.get(k, 0)
            if n == 0: continue
            a = self.box(key)
            if a[0] > target[2] or a[2] < target[0] or a[1] > target[3] or a[3] < target[1]: continue
            out.append((key, n))
            if key[0] < max_depth:
                d, x, y, z = key
                stack += [((d + 1, 2 * x + i, 2 * y + j, 2 * z + m), pg) for i in (0, 1) for j in (0, 1) for m in (0, 1)]
        return out

    def coverage(self, target):
        """Share of the pilot that has points, judged from the tree at roughly 250 m blocks."""
        side = self.info["bounds"][3] - self.info["bounds"][0]
        depth = max(0, round(math.log2(side / 250)))
        n = 24; hit = np.zeros((n, n), bool)
        gx, gy = np.linspace(target[0], target[2], n), np.linspace(target[1], target[3], n)
        for key, c in self.nodes(target, depth):
            if key[0] == depth:
                a = self.box(key); hit |= ((gx >= a[0]) & (gx < a[2]))[None, :] & ((gy >= a[1]) & (gy < a[3]))[:, None]
        return hit.mean()


def discover(target):
    names = set()
    for p in PREFIXES:
        token = None
        while True:
            q = {"list-type": 2, "delimiter": "/", "prefix": p, **({"continuation-token": token} if token else {})}
            xml = get(BUCKET + "?" + urllib.parse.urlencode(q)).decode()
            names |= set(re.findall(r"<Prefix>([^<]+)/</Prefix>", xml))
            m = re.search(r"<NextContinuationToken>([^<]+)<", xml)
            if not m: break
            token = m[1]
    cx, cy = (target[0] + target[2]) / 2, (target[1] + target[3]) / 2
    def look(n):
        try:
            e = Ept(BUCKET + urllib.parse.quote(n)); b = e.info.get("boundsConforming", e.info["bounds"])
            if b[0] <= cx <= b[3] and b[1] <= cy <= b[4]: return e, e.coverage(target)
        except Exception as err: print(f"  skipped {n}: {err}", file=sys.stderr)
    with cf.ThreadPoolExecutor(8) as ex: found = [r for r in ex.map(look, sorted(names)) if r and r[1] > 0]
    return sorted(found, key=lambda r: (r[1] > 0.8, r[0].year, r[1]), reverse=True)


# ---------- grids ----------
class Grid:
    """1 m squares in local metres; row 0 is the south edge."""
    def __init__(self, box, pad=60):
        s, w, n, e = box
        self.x0, self.y0 = math.floor((w - LON0) * KX) - pad, math.floor((s - LAT0) * KY) - pad
        self.w, self.h = math.ceil((e - LON0) * KX) + pad - self.x0, math.ceil((n - LAT0) * KY) + pad - self.y0
        self.top = np.full(self.w * self.h, -np.inf, np.float32)
        self.many, self.all = np.zeros(self.w * self.h, np.int32), np.zeros(self.w * self.h, np.int32)   # pulses that split, all pulses
        self.gs, self.gn = np.zeros(self.w * self.h), np.zeros(self.w * self.h, np.int32)

    def add(self, x, y, z, first, cls, split=None):
        c, r = np.floor(x - self.x0).astype(np.int64), np.floor(y - self.y0).astype(np.int64)
        ok = (c >= 0) & (r >= 0) & (c < self.w) & (r < self.h) & ~np.isin(cls, NOISE)
        idx = r * self.w + c
        f = ok & first; np.maximum.at(self.top, idx[f], z[f].astype(np.float32))
        if split is not None: self.all += np.bincount(idx[f], minlength=self.w * self.h).astype(np.int32); self.many += np.bincount(idx[f & split], minlength=self.w * self.h).astype(np.int32)
        g = ok & (cls == 2)
        self.gs += np.bincount(idx[g], z[g], self.w * self.h); self.gn += np.bincount(idx[g], minlength=self.w * self.h).astype(np.int32)

    def finish(self, scale):
        self.top = self.top.reshape(self.h, self.w) * scale
        self.seen = np.isfinite(self.top)
        if not self.seen.any() or not self.gn.any(): sys.exit("No usable first returns or no ground-class returns here.")
        near = nd.distance_transform_edt(~self.seen, return_distances=False, return_indices=True)
        self.top = nd.median_filter(self.top[tuple(near)], 3)
        g = np.divide(self.gs, self.gn, out=np.full(self.gs.shape, np.nan), where=self.gn > 0).reshape(self.h, self.w) * scale
        self.ground = g.astype(np.float32); self.gs = self.gn = None

    def mask(self, polys):
        """Squares whose centre is inside a polygon."""
        out = np.zeros((self.h, self.w), bool)
        for p in polys:
            x0, y0, x1, y1 = (int(math.floor(v)) for v in p.bounds)
            c0, r0, c1, r1 = max(x0 - self.x0, 0), max(y0 - self.y0, 0), min(x1 - self.x0 + 1, self.w), min(y1 - self.y0 + 1, self.h)
            if c1 <= c0 or r1 <= r0: continue
            xx, yy = np.meshgrid(np.arange(c0, c1) + self.x0 + .5, np.arange(r0, r1) + self.y0 + .5)
            out[r0:r1, c0:c1] |= shapely.contains_xy(p, xx, yy)
        return out

    def sample(self, x, y, src=None):
        return nd.map_coordinates(self.top if src is None else src, [y - self.y0 - .5, x - self.x0 - .5], order=1, mode="nearest")


def read_points(ept, target, grid, raw, workers=8):
    import laspy
    span = ept.info["span"]; side = ept.info["bounds"][3] - ept.info["bounds"][0]
    # Mercator metres are 1/cos(lat) longer than real ones. Stop where points are closer than 0.3 m.
    depth = math.ceil(math.log2(side * math.cos(math.radians(LAT0)) / span / 0.3))
    nodes = ept.nodes(target, depth); raw.mkdir(parents=True, exist_ok=True)
    print(f"{ept.name}: {len(nodes)} files, {sum(n for _, n in nodes) / 1e6:.1f} M points")
    def fetch(item):
        k = "-".join(map(str, item[0])); p = raw / f"{k}.laz"
        if not p.exists():
            t = p.with_suffix(".part"); t.write_bytes(get(f"{ept.base}ept-data/{k}.laz")); t.rename(p)
        return p
    times, count = [], 0
    with cf.ThreadPoolExecutor(workers) as ex:
        for lo in range(0, len(nodes), 64):          # batches keep memory flat
            for p in ex.map(fetch, nodes[lo:lo + 64]):
                las = laspy.read(p)
                x, y = to_local(np.asarray(las.x), np.asarray(las.y))
                grid.add(x, y, np.asarray(las.z), np.asarray(las.return_number) == 1, np.asarray(las.classification), np.asarray(las.number_of_returns) > 1)
                count += len(x)
                if "gps_time" in las.point_format.dimension_names and len(x): times += [float(las.gps_time.min()), float(las.gps_time.max())]
            print(f"  {min(lo + 64, len(nodes))}/{len(nodes)}", flush=True)
    flown = None
    if times and min(times) > 604800:                # adjusted standard GPS time, not seconds of the week
        day = lambda t: (datetime.datetime(1980, 1, 6) + datetime.timedelta(seconds=t + 1e9)).date().isoformat()
        flown = [day(min(times)), day(max(times))]
    return flown, count


def z_scale(grid_top, grid, asked):
    """Metres per unit of z. The Arch settles it: its top is 192 m, or 630 in feet."""
    ax, ay = (ARCH_LATLON[1] - LON0) * KX, (ARCH_LATLON[0] - LAT0) * KY
    c, r = int(ax - grid.x0), int(ay - grid.y0)
    top = grid_top[max(0, r - 25):r + 25, max(0, c - 25):c + 25]
    g = np.divide(grid.gs, grid.gn, out=np.full(grid.gs.shape, np.nan), where=grid.gn > 0).reshape(grid.h, grid.w)[max(0, r - 120):r + 120, max(0, c - 120):c + 120]
    rise = float(top.max() - np.nanmedian(g)) if np.isfinite(top).any() and np.isfinite(g).any() else float("nan")
    guess = min((1.0, 0.3048), key=lambda s: abs(rise * s - ARCH_TOP)) if np.isfinite(rise) else None
    good = guess and abs(rise * guess - ARCH_TOP) < 6
    if asked: s = {"m": 1.0, "ft": 0.3048}[asked]
    elif good: s = guess
    else: sys.exit(f"Could not confirm the height unit: the Arch rises {rise:.1f} in this data. Check ept.json, then pass --z-unit m or ft.")
    return s, {"arch_top_measured_m": round(rise * s, 1) if np.isfinite(rise) else None, "arch_top_published_m": ARCH_TOP, "agrees": bool(good and guess == s)}


# ---------- footprints ----------
def footprints(tiles, found=None):
    """Buildings with the same keys and cells as the viewer. Parts count only when no outline covers them."""
    yes = lambda t, k: t.get(k) and t[k] != "no"
    outs, parts = [], []
    for i, j in PILOT_CELLS:
        p = tiles / f"{i}_{j}.json"
        if not p.exists(): print(f"  no snapshot tile {p.name}", file=sys.stderr); continue
        extra = found / p.name if found else None
        for e in json.loads(p.read_text())["elements"] + (json.loads(extra.read_text())["elements"] if extra and extra.exists() else []):
            t = e.get("tags") or {}
            if not (yes(t, "building") or yes(t, "building:part")) or re.search("gateway arch", t.get("name", ""), re.I): continue
            if e["type"] == "way":
                g = e["geometry"]; shapes = [("w%d" % e["id"], g, [])] if len(g) >= 4 and g[0] == g[-1] else []
            else:
                get_ = lambda role: assemble([m["geometry"] for m in e["members"] if m["type"] == "way" and m["role"] == role and m.get("geometry")])
                O, I = get_("outer"), get_("inner")
                if not O or cell_of(*O[0][0]) != (i, j): continue
                shapes = [("r%d.%d" % (e["id"], n), o, I) for n, o in enumerate(O)]
            for key, o, inner in shapes:
                if yes(t, "building:part") and math.hypot((o[0][1] - ARCH_LATLON[1]) * KX, (o[0][0] - ARCH_LATLON[0]) * KY) < 115: continue   # pieces of the Arch
                if e["type"] == "way" and cell_of(*o[0]) != (i, j): continue
                P = Polygon(rings_of(o))
                P = P if P.is_valid else P.buffer(0)
                for h in inner:
                    H = Polygon(rings_of(h)).buffer(0)
                    if P.contains(H.representative_point()): P = P.difference(H)
                if P.geom_type == "MultiPolygon": P = max(P.geoms, key=lambda g: g.area)
                if P.is_empty or P.area < 8: continue
                (parts if not yes(t, "building") else outs).append({"key": key, "cell": f"{i}_{j}", "tags": t, "poly": P})
    tree = shapely.STRtree([o["poly"] for o in outs])
    return outs + [p for p in parts if not len(tree.query(p["poly"].centroid, predicate="within"))]


WIDE = {"motorway": 12, "trunk": 12, "primary": 13, "secondary": 11, "tertiary": 10, "residential": 8, "unclassified": 7, "living_street": 6, "service": 4.5,
        "motorway_link": 6.5, "trunk_link": 6.5, "primary_link": 6, "secondary_link": 6, "tertiary_link": 6, "footway": 3, "cycleway": 3, "path": 2.5, "pedestrian": 5, "rail": 5}
FAST = ("motorway", "trunk", "motorway_link", "trunk_link")


def raised_roads(grid, root):
    """Height of highways and bridges above the land around them, sampled every 6 m.

    Height = road surface minus the median ground within 80 m, so a street crossing a cutting stays level while an
    interstate on piers or an embankment rises. Returns [{id, kind, bridge, width, tags, pts: [[x, y, height, land elevation], ...]}].
    """
    ways = {}
    for i, j in PILOT_CELLS:
        p = root / "data/tiles" / f"{i}_{j}.json"
        for e in json.loads(p.read_text())["elements"] if p.exists() else []:
            t = e.get("tags") or {}
            if e["type"] == "way" and t.get("highway") in WIDE and t.get("tunnel") not in ("yes", "building_passage"): ways[e["id"]] = (t["highway"], t, rings_of(e["geometry"]))
    g = root / "data/derived/ground" / f"{AREA}.json"
    for n, r in enumerate(json.loads(g.read_text()).get("rail_bridges", []) if g.exists() else []): ways[-1 - n] = ("rail", {"bridge": "yes"}, [tuple(q) for q in r])
    # Land level: median of ground returns in 8 m blocks, then median over 80 m around.
    H, W = grid.h // 8, grid.w // 8; blk = grid.ground[:H * 8, :W * 8].reshape(H, 8, W, 8).transpose(0, 2, 1, 3).reshape(H, W, 64)
    with np.errstate(all="ignore"):
        import warnings; warnings.simplefilter("ignore"); land = np.nanmedian(blk, 2)
    land = land[tuple(nd.distance_transform_edt(np.isnan(land), return_distances=False, return_indices=True))]; land = nd.median_filter(land, 21)
    level = lambda x, y: nd.map_coordinates(land, [(y - grid.y0) / 8 - .5, (x - grid.x0) / 8 - .5], order=1, mode="nearest")
    width = lambda k, t: max(WIDE[k], float(t["lanes"]) * 3.5 if re.fullmatch(r"\d+", t.get("lanes", "")) and k not in ("footway",) else 0)
    lay = lambda t: int(t.get("layer", 1 if t.get("bridge") else 0)) if re.fullmatch(r"-?\d+", str(t.get("layer", 0))) else 0
    over = [(LineString(r).buffer(width(k, t) / 2 + 2), lay(t)) for k, t, r in ways.values() if t.get("bridge") and len(r) > 1]; tree = shapely.STRtree([o[0] for o in over]) if over else None
    prof, long_ = {}, set()
    for id_, (k, t, r) in ways.items():
        if len(r) < 2 or not (k in FAST or t.get("bridge")) or t.get("name") == "Eads Bridge": continue
        L = LineString(r); n = max(2, int(L.length / 6) + 1); d = np.linspace(0, L.length, n); P = shapely.get_coordinates(shapely.line_interpolate_point(L, d)); T = np.gradient(P, axis=0); T /= np.maximum(np.hypot(*T.T), 1e-6)[:, None]; N = np.c_[-T[:, 1], T[:, 0]]
        z = np.median([grid.sample(P[:, 0] + N[:, 0] * o, P[:, 1] + N[:, 1] * o) for o in np.linspace(-.25, .25, 5) * width(k, t)], 0) - level(P[:, 0], P[:, 1])
        hid = np.array([any(over[q][1] > lay(t) for q in tree.query(shapely.Point(p), predicate="intersects")) for p in P]) if tree else np.zeros(n, bool)   # something else passes above
        if hid.all(): continue
        z = np.interp(d, d[~hid], z[~hid])
        if t.get("bridge") and L.length > 220 and k != "rail":   # long river bridges: trusses overhead confuse the reading, so fit one smooth deck to its lower half
            lv = level(P[:, 0], P[:, 1]); a = z + lv; ok = np.ones(n, bool)
            for _ in range(4): fit = np.polyval(np.polyfit(d[ok], a[ok], 3), d); ok = (a - fit < .3) & (a - fit > -3); ok |= n < 12 or ok.sum() < 8
            z = np.where(np.abs(d - L.length / 2) < L.length / 2, fit - lv, z); long_.add(id_)
        z = nd.gaussian_filter1d(nd.median_filter(z, min(7, n), mode="nearest"), 1.5, mode="nearest"); z = np.where(z < 1.3, 0, np.minimum(z, 45)); z = nd.gaussian_filter1d(z, 1.5, mode="nearest")
        if z.max() > 1.5: prof[id_] = [P, z]
    # Carry heights down connected roads at no more than 6 percent, so ramps meet the street.
    node = lambda p: (round(p[0], 1), round(p[1], 1)); need = {}
    for id_, (P, z) in prof.items():
        for p, h in ((ways[id_][2][0], z[0]), (ways[id_][2][-1], z[-1])): need[node(p)] = max(need.get(node(p), 0), float(h))
    at = {}
    for id_, (k, t, r) in ways.items():
        if k in ("footway", "cycleway", "path", "pedestrian", "service", "rail"): continue
        for p in r: at.setdefault(node(p), []).append(id_)
    queue = [q for q in need.items() if q[1] > .6]
    while queue:
        q, h = queue.pop()
        if h < need.get(q, 0) - .01: continue
        for id_ in at.get(q, []):
            k, t, r = ways[id_]
            if id_ in prof and prof[id_][1].max() > 1.5 and "ramp" not in t: continue
            cum = np.r_[0, np.cumsum([math.dist(a, b) for a, b in zip(r, r[1:])])]; s0 = cum[[node(p) for p in r].index(q)]; L = LineString(r); n = max(2, int(L.length / 6) + 1); d = np.linspace(0, L.length, n); z = np.maximum(0, h - .06 * np.abs(d - s0))
            if id_ in prof: z = np.maximum(z, prof[id_][1])
            prof[id_] = [shapely.get_coordinates(shapely.line_interpolate_point(L, d)), z]; ways[id_] = (k, {**t, "ramp": "1"}, r)
            for p, c in zip(r, cum):
                v = h - .06 * abs(c - s0)
                if v > .6 and v > need.get(node(p), 0) + .05: need[node(p)] = v; queue.append((node(p), v))
    # Make neighbouring ends agree exactly.
    for id_, (P, z) in prof.items():
        r = ways[id_][2]
        for e, p in ((0, r[0]), (-1, r[-1])):
            want = need.get(node(p), z[e]); n = len(z); w = np.clip(1 - np.arange(n) * 6 / 30, 0, 1); z += (want - z[e]) * (w if e == 0 else w[::-1])
    return [{"id": i, "kind": ways[i][0], "bridge": bool(ways[i][1].get("bridge")), **({"long": True} if i in long_ else {}), "width": round(width(*ways[i][:2]), 1), "tags": {k: ways[i][1][k] for k in ("name", "lanes", "oneway") if k in ways[i][1]},
             "pts": [[round(float(a), 1), round(float(b), 1), round(float(max(0, h)), 2), round(float(v), 2)] for (a, b), h, v in zip(P, z, level(P[:, 0], P[:, 1]))]} for i, (P, z) in prof.items() if z.max() > .8], ways, width


def save_roads(up, dataset, folder):
    """Split by cell: each 6 m piece goes to the cell its middle is in."""
    folder.mkdir(parents=True, exist_ok=True); per = {c: [] for c in PILOT_CELLS}
    for r in up:
        run, was = [], None
        for a, b in zip(r["pts"], r["pts"][1:]):
            c = cell_of(LAT0 + (a[1] + b[1]) / 2 / KY, LON0 + (a[0] + b[0]) / 2 / KX)
            if c != was:
                if len(run) > 1 and was in per: per[was].append({**r, "pts": run})
                run, was = [a], c
            run.append(b)
        if len(run) > 1 and was in per: per[was].append({**r, "pts": run})
    ids = [r["id"] for r in up]
    for (i, j), v in per.items(): (folder / f"{i}_{j}.json").write_text(json.dumps({"dataset": dataset, "made_by": "scripts/lidar.py raised_roads()", "roads": v}, separators=(",", ":")))
    (folder / f"ids-{AREA}.json").write_text(json.dumps(ids))


def find_buildings(grid, builds, roads=None):
    """Outlines for buildings nobody has mapped, from the lidar alone.

    A roof is higher than 2.6 m, smooth, and returns single echoes; a tree is rough and splits the pulse.
    Outlines are squared up to the building's main direction. Good to about 1 m; small sheds and
    buildings under trees are missed, and bridges or parked trailers can slip in.
    """
    near = nd.distance_transform_edt(np.isnan(grid.ground), return_distances=False, return_indices=True)
    high = grid.top - grid.ground[tuple(near)]
    box = lambda a, n: nd.uniform_filter(a.astype(np.float32), n)
    split = box(grid.many.reshape(grid.h, grid.w), 3) / np.maximum(box(grid.all.reshape(grid.h, grid.w), 3), 1e-6)
    m = box(high, 3); rough = np.sqrt(np.maximum(box(high ** 2, 3) - m * m, 0)); core = (high > 2.6) & (split < .3) & (rough < 1.1)
    core = nd.binary_opening(core, np.ones((4, 4)))
    whole = nd.binary_dilation(core, np.ones((3, 3)), 2) & (high > 2.3) & (split < .75) | core
    whole = nd.binary_closing(whole, np.ones((3, 3))) & ~nd.binary_dilation(grid.mask([b["poly"] for b in builds]), iterations=2)
    if roads: whole &= ~grid.mask(roads)                   # raised roads and rail bridges look like flat roofs
    whole = nd.binary_opening(whole, np.ones((3, 3))); L, n = nd.label(whole); out = []
    for k, sl in enumerate(nd.find_objects(L), 1):
        c = L[sl] == k
        if c.sum() < 45 or core[sl][c].mean() < .45: continue
        rr, cc = np.nonzero(c); x, y = cc + sl[1].start + grid.x0 + .5, rr + sl[0].start + grid.y0 + .5; best = None
        for deg in range(0, 90, 3):                        # direction that packs the shape into the tightest box
            t = math.radians(deg); u, v = x * math.cos(t) + y * math.sin(t), -x * math.sin(t) + y * math.cos(t); a = np.ptp(u) * np.ptp(v)
            if best is None or a < best[0]: best = (a, t)
        t = best[1]; co, si = math.cos(t), math.sin(t); u, v = x * co + y * si, -x * si + y * co
        if c.sum() > .80 * (np.ptp(u) + 1) * (np.ptp(v) + 1): g = shapely.box(u.min() - .5, v.min() - .5, u.max() + .5, v.max() + .5)
        else:
            U, V = np.meshgrid(np.arange(u.min() - 2, u.max() + 3), np.arange(v.min() - 2, v.max() + 3)); X, Y = U * co - V * si, U * si + V * co
            hit = nd.map_coordinates(c.astype(np.float32), [Y - grid.y0 - .5 - sl[0].start, X - grid.x0 - .5 - sl[1].start], order=1, mode="constant") > .5
            hit = nd.binary_opening(nd.binary_closing(np.pad(hit, 4), np.ones((5, 5))), np.ones((4, 4)))[4:-4, 4:-4]
            if not hit.any(): continue
            g = shapely.union_all(shapely.box(U[hit] - .5, V[hit] - .5, U[hit] + .5, V[hit] + .5)).simplify(1.6); g = max(getattr(g, "geoms", [g]), key=lambda q: q.area); g = Polygon(g.exterior)
        if g.area < 45: continue
        g = shapely.transform(g, lambda a: a @ np.array([[co, si], [-si, co]]))
        if roads:                                          # slivers left beside a raised road
            near_road = shapely.STRtree(roads); hits = near_road.query(g.buffer(4), predicate="intersects"); fat = g.area / max(g.length, 1)
            if len(hits) and (fat < 2.2 or shapely.union_all([roads[q].buffer(4) for q in hits]).intersection(g).area > .5 * g.area): continue
        out.append(g)
    return out


def find_trees(grid, builds, gap=8):
    """Tree tops: high, rough places that split the laser pulse, away from buildings. One per 8 m at most.
    The survey was flown in February, so crowns are bare and some trees read low or are missed."""
    near = nd.distance_transform_edt(np.isnan(grid.ground), return_distances=False, return_indices=True)
    high = grid.top - grid.ground[tuple(near)]; box = lambda a, n: nd.uniform_filter(a.astype(np.float32), n)
    split = box(grid.many.reshape(grid.h, grid.w), 5) / np.maximum(box(grid.all.reshape(grid.h, grid.w), 5), 1e-6)
    leafy = (high > 3.5) & (high < 38) & (split > .22) & ~nd.binary_dilation(grid.mask([b["poly"] for b in builds]), iterations=2)
    h = nd.gaussian_filter(np.where(leafy, high, 0), 1.2); r, c = np.nonzero((h == nd.maximum_filter(h, gap)) & (h > 3))
    return np.c_[c + grid.x0 + .5, r + grid.y0 + .5, np.minimum(high[r, c], 32)]


def save_trees(t, dataset, folder, most=1100):
    g = folder.parent / "ground" / f"{AREA}.json"                # boats and driftwood are not trees
    if g.exists() and len(t): wet = shapely.union_all([Polygon(q["outer"], q.get("holes") or []).buffer(0) for q in json.loads(g.read_text())["water"]] or [Polygon()]); t = t[~shapely.contains_xy(wet, t[:, 0], t[:, 1])]
    folder.mkdir(parents=True, exist_ok=True); per = {c: [] for c in PILOT_CELLS}
    for x, y, h in t:
        c = cell_of(LAT0 + y / KY, LON0 + x / KX)
        if c in per: per[c].append([round(float(x), 1), round(float(y), 1), round(float(h), 1)])
    for (i, j), a in per.items():
        a.sort(key=lambda q: -q[2]); (folder / f"{i}_{j}.json").write_text(json.dumps({"dataset": dataset, "made_by": "scripts/lidar.py find_trees()", "trees_x_y_height": a[:most]}, separators=(",", ":")))
    return sum(min(most, len(a)) for a in per.values())


def save_found(polys, dataset, folder):
    """One file per cell, laid out like the map tiles. IDs start at 9 000 000 000 so they can't clash with OpenStreetMap."""
    folder.mkdir(parents=True, exist_ok=True); per = {c: [] for c in PILOT_CELLS}
    base = 9_000_000_000 + (zlib.crc32(AREA.encode()) % 8000) * 100_000
    for n, P in enumerate(polys):
        o = [[round(LAT0 + y / KY, 7), round(LON0 + x / KX, 7)] for x, y in P.exterior.coords]; c = cell_of(*o[0])
        if c in per: per[c].append({"type": "way", "id": base + n, "tags": {"building": "yes", "found": "lidar"}, "geometry": o})
    for (i, j), e in per.items(): (folder / f"{i}_{j}.json").write_text(json.dumps({"dataset": dataset, "made_by": "scripts/lidar.py find_buildings()", "elements": e}, separators=(",", ":")))
    return sum(map(len, per.values()))


def line_up(grid, builds):
    """Shift (east, north) in metres to add to the lidar so tall things land inside footprints."""
    m = grid.mask([b["poly"] for b in builds]); ring = nd.binary_dilation(m, iterations=4) & ~nd.binary_dilation(m, iterations=1)
    near = nd.distance_transform_edt(np.isnan(grid.ground), return_distances=False, return_indices=True)
    high = np.clip(grid.top - grid.ground[tuple(near)], 0, 8)
    score = lambda dx, dy: (lambda s: float(s[m].mean() - s[ring].mean()))(np.roll(high, (dy, dx), (0, 1)))
    if not m.any(): return (0, 0), {}
    S = {(dx, dy): score(dx, dy) for dx in range(-4, 5) for dy in range(-4, 5)}
    best = max(S, key=S.get)
    if S[best] - S[(0, 0)] < 0.05: best = (0, 0)
    return best, {"contrast_before_m": round(S[(0, 0)], 2), "contrast_after_m": round(S[best], 2)}


# ---------- one roof ----------
def frame(poly):
    """Main wall direction: length-weighted, every 90 degrees counted as the same."""
    a = np.asarray(poly.exterior.coords); d = np.diff(a, axis=0); L = np.hypot(*d.T)
    return float(np.angle(np.sum(L * np.exp(4j * np.arctan2(d[:, 1], d[:, 0])))) / 4)


def rings_out(g):
    """[[outer, hole, ...], ...] from a (multi)polygon, 0.1 m."""
    polys = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area >= 12]
    r = lambda ring: [[round(x, 1), round(y, 1)] for x, y in ring.coords[:-1]]
    return [[r(p.exterior)] + [r(h) for h in p.interiors if Polygon(h).area >= 12] for p in polys]


def find_levels(v):
    """Flat levels as (height, cell count): take the fullest 1.2 m band, remove it, repeat."""
    left, out, need = np.sort(v), [], max(25, 0.015 * len(v))
    while len(out) < 14 and len(left) >= need:
        n = np.searchsorted(left, left + 1.2, "right") - np.arange(len(left)); k = int(n.argmax())
        if n[k] < need: break
        mid = float(np.median(left[k:k + n[k]])); keep = np.abs(left - mid) > 0.6
        out.append((mid, int((~keep).sum()))); left = left[keep]
    return out


def measure(b, grid):
    built = max([int(y) for y in re.findall(r"(?<!\d)\d{4}(?!\d)", b["tags"].get("start_date", ""))] or [0])
    if grid.year and built > grid.year: return {"t": "absent", "why": f"built in {built}, after the flight"}
    P = b["poly"]; th = frame(P); c, s = math.cos(th), math.sin(th)
    # ground: class 2 returns in a ring around the walls
    minx, miny, maxx, maxy = (int(v) for v in P.buffer(26).bounds)
    ys, xs = np.mgrid[max(miny, grid.y0):min(maxy, grid.y0 + grid.h - 1), max(minx, grid.x0):min(maxx, grid.x0 + grid.w - 1)]
    if xs.size == 0: return {"t": "absent", "why": "outside the grid"}
    G = grid.ground[ys - grid.y0, xs - grid.x0]; base = None
    for reach in (6, 12, 25):
        q = shapely.contains_xy(P.buffer(reach).difference(P.buffer(1)), xs + .5, ys + .5) & ~np.isnan(G)
        if q.sum() >= 20: base = float(np.median(G[q])); break
    if base is None: return {"t": "absent", "why": "no ground returns nearby"}

    # sample the surface square to the building
    pts = np.asarray(P.exterior.coords); u, v = pts @ [c, s], pts @ [-s, c]
    step = 1.0 if P.area < 40000 else 2.0
    U, V = np.arange(u.min() - 3, u.max() + 3.01, step), np.arange(v.min() - 3, v.max() + 3.01, step)
    uu, vv = np.meshgrid(U, V); X, Y = uu * c - vv * s, uu * s + vv * c
    for shrink in (1.2, 0.6, 0.0):
        inn = shapely.contains_xy(P.buffer(-shrink), X, Y)
        if inn.sum() >= 12: break
    if b.get("without") is not None:                       # other buildings on it or against it
        clear = inn & ~shapely.contains_xy(b["without"].buffer(2.5), X, Y)
        if clear.sum() >= max(12, 0.4 * inn.sum()): inn = clear
    if inn.sum() < 4: return {"t": "absent", "why": "too small to measure"}
    seen = grid.sample(X[inn], Y[inn], grid.seen.astype(np.float32)).mean()
    if seen < 0.5: return {"t": "absent", "why": "too few lidar returns"}
    H = grid.sample(X, Y) - base
    H = H[tuple(nd.distance_transform_edt(~inn, return_distances=False, return_indices=True))]   # carry the roof out to the walls
    clean = nd.median_filter(nd.grey_opening(H, 3), 3)        # drops aerials and small vents, keeps edges
    # Radio masts: open lattice that would be drawn as a solid tower. Left out, and noted in the record.
    tall, n = nd.label((clean > np.median(clean[inn]) + 45) & inn); mast = None
    for k in range(1, n + 1):
        m = tall == k
        if m.sum() * step * step < min(200, 0.15 * P.area):
            mast = round(float(clean[m].max()), 1); keep = inn & ~nd.binary_dilation(m, iterations=3)
            clean = clean[tuple(nd.distance_transform_edt(~keep, return_distances=False, return_indices=True))]
    extra = {"g": round(base, 2), **({"mast_left_out_m": mast} if mast else {})}   # g: ground height in the survey's own datum
    for _ in range(2):                                         # sharpen walls: at a big jump, snap to the nearer side
        lo, hi = nd.minimum_filter(clean, 3), nd.maximum_filter(clean, 3)
        clean = np.where(hi - lo > 6, np.where(clean - lo < hi - clean, lo, hi), clean)
    val = clean[inn]; mid = float(np.median(val))
    if np.percentile(val, 90) < 2.0: return {"t": "absent", "why": "lidar shows open ground", "lidar_h": round(mid, 1)}

    lv = sorted(h for h, _ in find_levels(val)); merged = []
    for h in lv:
        if merged and h - merged[-1][-1] < 1.8: merged[-1].append(h)
        else: merged.append([h])
    lv = np.array([np.mean(m) for m in merged])
    if len(lv):
        near = np.abs(val[:, None] - lv).argmin(1); res = val - lv[near]
        share = float((np.abs(res) <= 1.0).mean())
        # Height range in 3 m windows tells roofs apart: flat ones are level or jump, sloped ones sit in between.
        # Limits were set by comparing about 65 Downtown roofs in the 2017 survey.
        span = (nd.maximum_filter(clean, 3) - nd.minimum_filter(clean, 3))[inn]
        level, sloped = float((span < 0.35).mean()), float(((span >= 0.35) & (span < 2)).mean())
        if share >= 0.7 and level >= 0.28 and sloped < 0.42:
            lab = np.abs(clean[..., None] - lv).argmin(-1); layers, inside = [], np.ones_like(inn)
            cell = step / 2
            for k, h in enumerate(lv):
                if h < 2: continue                             # light well or yard down to the street
                if k == 0: layers.append({"top": round(float(h), 1)})   # no rings: the whole footprint
                else:
                    m = (lab >= k) & inside
                    kern = np.ones((3, 3)); m = nd.binary_closing(np.pad(nd.binary_opening(m, kern), 3, "edge"), kern)[3:-3, 3:-3] & inside
                    L, n = nd.label(m); size = np.bincount(L.ravel()); m = m & (size[L] * step * step >= 25)
                    if not m.any(): continue
                    g = shapely.union_all(shapely.box(uu[m] - cell, vv[m] - cell, uu[m] + cell, vv[m] + cell)).simplify(1.05 * step)
                    g = shapely.transform(g, lambda a: a @ np.array([[c, s], [-s, c]])).buffer(0).intersection(P)
                    rings = rings_out(g)
                    if not rings: continue
                    layers.append({"top": round(float(h), 1), "rings": rings}); inside = m
            if layers: return {"t": "levels", "h": layers[-1]["top"], "layers": layers, "fit": round(share, 2), **extra}

    # not flat: keep the surface, coarser on big roofs
    s2 = 1.0 if P.area < 8000 else 2.0 if P.area < 45000 else 3.0
    U2, V2 = np.arange(U[0], U[-1] + 0.01, s2), np.arange(V[0], V[-1] + 0.01, s2)
    a, d = np.meshgrid(U2, V2); k = [(d - V[0]) / step, (a - U[0]) / step]
    h = np.maximum(nd.map_coordinates(clean, k, order=0, mode="nearest"), 0.1)
    return {"t": "surface", "h": round(float(np.percentile(val, 99.5)), 1), "eave": round(float(np.percentile(val, 10)), 1),
            "a": round(th, 5), "u0": round(float(U2[0]), 2), "v0": round(float(V2[0]), 2), "s": s2, "nx": len(U2), "ny": len(V2),
            "dm": np.rint(h * 10).astype(int).ravel().tolist(), **extra}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source"); ap.add_argument("--list", action="store_true"); ap.add_argument("--z-unit", choices=["m", "ft"])
    ap.add_argument("--root", type=pathlib.Path, default=ROOT, help=argparse.SUPPRESS)   # used by the test
    a = ap.parse_args(); root = a.root
    s, w, n, e = PILOT_BOX; target = (*merc(s, w), *merc(n, e))
    if a.source: ept = Ept(a.source)
    else:
        found = discover(target)
        for d, cov in found: print(f"  {d.name:60s} year in name {d.year or '?'}  covers {cov:.0%}")
        if a.list: return
        if not found: sys.exit("No public 3DEP dataset covers the pilot.")
        ept = found[0][0]

    grid = Grid(PILOT_BOX)
    flown, count = read_points(ept, target, grid, root / "data" / "raw" / "lidar" / ept.name)
    if AREA == "downtown": scale, check = z_scale(grid.top.reshape(grid.h, grid.w), grid, a.z_unit)
    else:   # no Arch here: use the unit confirmed Downtown, for the same dataset only
        first = json.loads((root / "data/derived/lidar/manifest.json").read_text())
        if first["dataset"] != ept.name: sys.exit("Downtown used another dataset, so the height unit isn't confirmed.")
        scale, check = first["z_metres_per_unit"], {**first["arch_check"], "note": "checked Downtown, same dataset"}
    print("Arch check:", check)
    grid.finish(scale)
    found = root / "data" / "derived" / "footprints"; builds = footprints(root / "data" / "tiles")
    if not builds: sys.exit("No footprints. Run scripts/tiles.py pilot first.")
    (dx, dy), quality = line_up(grid, builds); print(f"Shift {dx} m east, {dy} m north {quality}")
    grid.x0 += dx; grid.y0 += dy
    up, ways, width = raised_roads(grid, root) if root == ROOT else ([], {}, None); save_roads(up, ept.name, root / "data/derived/roads") if up else None
    lift = {r["id"] for r in up}; decks = [LineString(r).buffer(width(k, t) / 2 + 3) for i, (k, t, r) in ways.items() if len(r) > 1 and (i in lift or t.get("bridge"))]
    print(len(up), "raised road pieces")
    if root == ROOT: print(save_trees(find_trees(grid, builds + [{"poly": q} for q in decks]), ept.name, root / "data/derived/trees"), "trees")
    if AREA != "downtown":
        n = save_found(find_buildings(grid, builds, decks), ept.name, found); print(f"{len(builds)} mapped buildings, {n} more found in the lidar"); builds = footprints(root / "data" / "tiles", found)

    grid.year = int(flown[1][:4]) if flown else 0
    tree = shapely.STRtree([b["poly"] for b in builds])
    for b in builds:   # a tower mapped on top of its garage, or right against it, must not raise the garage
        near = [builds[k] for k in tree.query(b["poly"].buffer(2)) if builds[k] is not b]
        hits = [q["poly"] for q in near if q["poly"].intersection(b["poly"]).area < 0.5 * b["poly"].area]
        for q in near:   # pieces mapped inside a building share its construction date
            if q["tags"].get("start_date") and "start_date" not in b["tags"] and q["poly"].intersection(b["poly"]).area > 0.5 * b["poly"].area:
                b["tags"] = {**b["tags"], "start_date": q["tags"]["start_date"]}
        if hits: b["without"] = shapely.union_all(hits)
    out = {f"{i}_{j}": {} for i, j in PILOT_CELLS}; tally = {}; notes = []
    for b in builds:
        r = measure(b, grid); out[b["cell"]][b["key"]] = r; tally[r["t"]] = tally.get(r["t"], 0) + 1
        try: tag = float(re.match(r"\s*([\d.]+)\s*m?\s*$", b["tags"].get("height", ""))[1])
        except (TypeError, ValueError): tag = None
        notes.append({"key": b["key"], "name": b["tags"].get("name"), "result": r["t"], "lidar_m": r.get("h"), "osm_m": tag, "area_m2": round(b["poly"].area)})
    today = datetime.date.today().isoformat()
    folder = root / "data" / "derived" / "lidar"; folder.mkdir(parents=True, exist_ok=True)
    for k, v in out.items():
        (folder / f"{k}.json").write_text(json.dumps({"dataset": ept.name, "made": today, "made_by": "scripts/lidar.py", "buildings": v}, separators=(",", ":")))
    big = [x for x in notes if x["osm_m"] and x["lidar_m"] and abs(x["osm_m"] - x["lidar_m"]) > max(4, 0.12 * x["osm_m"])]
    man = {"dataset": ept.name, "url": ept.base, "flown": flown, "points_read": count, "license": "Public domain (US government)", "made": today,
           "made_by": "scripts/lidar.py", "z_metres_per_unit": scale, "arch_check": check, "shift_east_north_m": [dx, dy], "shift_quality": quality,
           "counts": tally, "cells": sorted(out),
           "disagrees_with_osm_height": sorted(big, key=lambda x: -abs(x["osm_m"] - x["lidar_m"])),
           "named_buildings": sorted((x for x in notes if x["name"]), key=lambda x: -(x["lidar_m"] or 0))}
    (folder / MANIFEST).write_text(json.dumps(man, indent=1))
    (root / "evidence").mkdir(exist_ok=True)
    if AREA != "downtown": return print(AREA, tally)
    (root / "evidence" / "lidar-3dep.json").write_text(json.dumps({
        "claim": "Building heights and roof shapes are measured: first-return lidar surface minus nearby ground returns, inside OpenStreetMap footprints.",
        "url": ept.base + "ept.json", "locator": f"Point cloud {ept.name}; per-building results in data/derived/lidar/, method in scripts/lidar.py",
        "credit": "U.S. Geological Survey, 3D Elevation Program", "date_checked": today, "used_in": "viewer/geometry.js",
        "status": "checked" if check["agrees"] else "needs checking"}, indent=2) + "\n")
    print(tally, f"| {len(big)} differ from an OSM height tag (see manifest.json)")


if __name__ == "__main__":
    main()
