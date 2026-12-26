"""Water and parking lots for one offline area, clipped to its box.

  OSTL_AREA=forest-park python scripts/ground.py    # writes data/derived/ground/<area>.json
Source: OpenStreetMap (ODbL). Bridges are cut out of the water so they stay visible in the aerial.
"""
import datetime, json, math, pathlib, sys, time
import shapely
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union
import geo, tiles
from geo import KX, KY, LAT0, LON0

ROOT = pathlib.Path(__file__).resolve().parent.parent
Q = ('[out:json][timeout:120];(way["natural"="water"]({b});relation["natural"="water"]({b});way["amenity"="parking"]["parking"!~"multi-storey|underground"]({b});'
     'relation["amenity"="parking"]({b});way["man_made"="bridge"]({b});way["bridge"]["highway"]({b});way["bridge"]["railway"]({b}););out geom({b});')


def main():
    out = ROOT / "data/derived/ground" / f"{geo.AREA}.json"; out.parent.mkdir(parents=True, exist_ok=True)
    s, w, n, e = geo.PILOT_BOX; tiles.QUERY = Q; old = sorted((ROOT / "data/raw/overpass").glob(f"*/ground-{geo.AREA}.json"))
    data = json.loads(old[-1].read_text()) if old else None        # delete the raw file to download again
    for k in range(0 if data else 8):
        url, data = tiles.fetch((s, w, n, e), {})
        if data: break
        time.sleep(30)
    if not data: sys.exit("servers busy")
    raw = ROOT / "data/raw/overpass" / datetime.date.today().isoformat(); raw.mkdir(parents=True, exist_ok=True); (raw / f"ground-{geo.AREA}.json").write_text(json.dumps(data))
    L = lambda g: [((p["lon"] - LON0) * KX, (p["lat"] - LAT0) * KY) for p in g if p]
    frame = box((w - LON0) * KX, (s - LAT0) * KY, (e - LON0) * KX, (n - LAT0) * KY); water, park, bridge = [], [], []
    def poly(el):
        if el["type"] == "way": g = L(el.get("geometry", [])); return Polygon(g).buffer(0) if len(g) > 3 and g[0] == g[-1] else None
        lines = {"outer": [], "inner": []}
        for m in el.get("members", []):
            run = []                                          # clipped members have gaps (null points)
            for p in m.get("geometry") or []:
                if p: run.append(((p["lon"] - LON0) * KX, (p["lat"] - LAT0) * KY))
                else:
                    if len(run) > 1: lines.get(m.get("role") or "outer", lines["outer"]).append(LineString(run))
                    run = []
            if len(run) > 1: lines.get(m.get("role") or "outer", lines["outer"]).append(LineString(run))
        if not lines["outer"]: return None
        whole = list(polygonize(unary_union(lines["outer"])))
        ring = frame.buffer(5)                                # close big rivers along the edge of the box
        from collections import Counter
        tips = Counter(c for l in lines["outer"] for c in (l.coords[0], l.coords[-1])); lines["outer"] += [LineString([c, ring.exterior.interpolate(ring.exterior.project(shapely.Point(c)))]) for c, k in tips.items() if k == 1 and ring.contains(shapely.Point(c)) and ring.exterior.distance(shapely.Point(c)) < 400]   # the last stretch to the edge
        parts = list(polygonize(unary_union(lines["outer"] + [ring.exterior]))); inner = unary_union([p for p in polygonize(unary_union(lines["inner"]))]) if lines["inner"] else Polygon()
        if whole: return unary_union(whole).difference(inner)
        return max(parts, key=lambda p: 0) if False else ("river", parts, inner)
    for el in data["elements"]:
        t = el.get("tags", {})
        if t.get("man_made") == "bridge": p = poly(el); p is not None and not isinstance(p, tuple) and bridge.append(p.buffer(1)); continue
        if t.get("bridge") and (t.get("highway") or t.get("railway")): g = L(el.get("geometry", [])); len(g) > 1 and bridge.append(LineString(g).buffer(7 if t.get("highway") not in ("footway", "path", "cycleway") else 2)); continue
        p = poly(el)
        if p is None: continue
        if isinstance(p, tuple):
            name = t.get("name", "")                          # a river running through: keep the pieces that are water at the river's own middle
            print("river", name, len(p[1]), "pieces", [round(q.area / 1e4) for q in p[1]]); water.append(("river", p)); continue
        (water if t.get("natural") == "water" else park).append((t.get("name", ""), p) if t.get("natural") == "water" else p)
    rail = [[[round(x, 1), round(y, 1)] for x, y in L(el.get("geometry", []))] for el in data["elements"] if el.get("tags", {}).get("railway") in ("rail", "light_rail") and el["tags"].get("bridge")]
    B = unary_union(bridge) if bridge else Polygon(); res = {"water": [], "parking": [], "rail_bridges": [r for r in rail if len(r) > 1]}
    def add(where, p, name=""):
        for g in getattr(p, "geoms", [p]):
            if g.geom_type != "Polygon" or g.area < 25: continue
            g = g.simplify(.4); r = lambda c: [[round(x, 1), round(y, 1)] for x, y in c.coords[:-1]]
            res[where].append({"name": name, "outer": r(g.exterior), "holes": [r(h) for h in g.interiors if Polygon(h).area > 6]})
    for name, p in water:
        if name == "river":
            _, parts, inner = p; east = max(parts, key=lambda q: q.area) if len(parts) == 1 else None
            for q in parts:                                   # downtown and Chain of Rocks: the river is the piece holding a known mid-river point
                if any(q.contains(shapely.Point((lo - LON0) * KX, (la - LAT0) * KY)) for la, lo in ((38.6285, -90.1795), (38.6200, -90.1815), (38.7585, -90.1755), (38.7560, -90.1745))): add("water", q.intersection(frame).difference(inner).difference(B), "Mississippi River")
        else: add("water", p.intersection(frame).difference(B), name)
    for p in park: add("parking", p.intersection(frame))
    out.write_text(json.dumps({"snapshot": data.get("osm3s", {}).get("timestamp_osm_base"), "license": "ODbL, (c) OpenStreetMap contributors", "made_by": "scripts/ground.py", **res}, separators=(",", ":")))
    print(geo.AREA, len(res["water"]), "water,", len(res["parking"]), "parking", out.stat().st_size // 1000, "kB")


if __name__ == "__main__":
    main()
