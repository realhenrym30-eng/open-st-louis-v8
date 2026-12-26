"""Take out lidar-found "buildings" that are really water or road bridges, or that the aerial shows are trees.

Reads data/derived/footprints/*.json (only shapes tagged found=lidar), data/city/water.json and the OSM road lines in data/tiles.
Writes the footprints back without them, and data/derived/footprints-removed.json with the reason for each.
Mapped OSM buildings are never touched."""
import json, math
from pathlib import Path
from shapely import LineString, Polygon, STRtree
import geo
ROOT = Path(__file__).resolve().parents[1]
KX, KY, LA, LO = 111320 * math.cos(math.radians(38.627)), 110950, 38.627, -90.191
xy = lambda g: [((lo - LO) * KX, (la - LA) * KY) for la, lo in g]
BIG = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified"}
BIG |= {b + "_link" for b in BIG}
# Forest Park shapes compared by eye with the 2022 aerial: trees, plaza, terraces, rock work beside real buildings.
BY_EYE = {f"w9662100{n}" for n in (631, 632, 634, 636, 637, 641, 643, 647, 648, 652, 662, 663, 664, 671, 673, 727)}

def main():
    lakes = [Polygon(w["outer"]).buffer(0) for w in json.load(open(ROOT / "data/city/water.json"))["water"] if len(w["outer"]) > 3]
    T, roads, seen = STRtree(lakes), [], set()
    for f in (ROOT / "data/tiles").glob("*.json"):
        for e in json.load(open(f)).get("elements", []):
            t = e.get("tags", {})
            if t.get("highway") in BIG and t.get("tunnel") in (None, "no") and e["id"] not in seen and len(e.get("geometry") or []) > 1:
                seen.add(e["id"]); roads.append(LineString(xy(e["geometry"])))
    R, out, p = STRtree(roads), {}, ROOT / "data/derived/footprints-removed.json"
    if p.exists(): out = json.load(open(p))["removed"]
    for f in sorted((ROOT / "data/derived/footprints").glob("*.json")):
        d, keep = json.load(open(f)), []
        for e in d["elements"]:
            k, why = f"w{e['id']}", None
            if e.get("tags", {}).get("found") == "lidar" and len(e.get("geometry") or []) > 3:
                q = Polygon(xy(e["geometry"])).buffer(0); a = q.area or 1
                if k in BY_EYE: why = "not a building in the aerial"
                elif sum(lakes[i].intersection(q).area for i in T.query(q)) / a > .3: why = "stands on mapped water"
                elif sum(roads[i].intersection(q).length for i in R.query(q)) / math.sqrt(a) > .7: why = "a public road runs through it: a bridge or ramp"
            if why: out[k] = why
            else: keep.append(e)
        if len(keep) < len(d["elements"]): d["elements"] = keep; json.dump(d, open(f, "w"), separators=(",", ":"))
    json.dump({"note": "Lidar-found shapes taken out by scripts/clean_found.py", "removed": out}, open(p, "w"), indent=0)
    from collections import Counter; print(len(roads), "roads;", Counter(out.values()))
if __name__ == "__main__": main()
