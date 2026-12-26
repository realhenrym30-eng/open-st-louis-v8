"""Download OpenStreetMap data into snapshot tiles that the viewer loads first.

Snapshots make the site fast and reliable: visitors read files from this repo
instead of waiting on busy public Overpass servers.

Usage (from the repo root):
  python scripts/tiles.py downtown                 # one named area
  python scripts/tiles.py downtown cwe forest-park
  python scripts/tiles.py --bbox 38.61 -90.21 38.64 -90.18
  python scripts/tiles.py downtown --refresh       # re-download cells you already have
  python scripts/tiles.py --list                   # show named areas

Writes:
  data/raw/overpass/<date>/<cell>.json   full server response, never edited (git-ignored)
  data/tiles/<cell>.json                 trimmed copy the viewer reads
  data/tiles/manifest.json               list of available cells
"""
import argparse, datetime, json, math, pathlib, sys, time, urllib.error, urllib.parse, urllib.request
from geo import DY, DX, cell_box

QUERY_VERSION = 1   # bump together with viewer/data.js when QUERY changes
QUERY = ('[out:json][timeout:90];(way["building"]({b});way["building:part"]({b});'
         'relation["building"]["type"="multipolygon"]({b});relation["building:part"]["type"="multipolygon"]({b});'
         'node["natural"="tree"]({b});way["natural"="wood"]({b});way["landuse"="forest"]({b});way["highway"]({b}););out geom qt;')
MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.osm.jp/api/interpreter",
]
AREAS = {   # south, west, north, east (approximate)
    "pilot": (38.6151, -90.2143, 38.6399, -90.1761),   # exactly the cells in geo.PILOT_CELLS
    "downtown": (38.615, -90.207, 38.640, -90.176),
    "cwe": (38.633, -90.275, 38.652, -90.245),
    "forest-park": (38.627, -90.306, 38.651, -90.262),
    "soulard": (38.598, -90.215, 38.612, -90.195),
    "the-hill": (38.608, -90.290, 38.623, -90.265),
    "clayton": (38.642, -90.345, 38.656, -90.322),
}
KEEP_PREFIX = ("building", "roof", "height", "min_height", "name", "highway", "lanes", "oneway", "width", "natural",
               "landuse", "layer", "bridge", "tunnel", "sidewalk", "area", "addr:housenumber", "addr:street", "colour", "shop", "start_date")
ROOT = pathlib.Path(__file__).resolve().parent.parent


def query(box):
    return QUERY.format(b=",".join(f"{v:.5f}" for v in box))


def trim(el):
    tags = {k: v for k, v in (el.get("tags") or {}).items() if k.startswith(KEEP_PREFIX)}
    pt = lambda g: [round(g["lat"], 7), round(g["lon"], 7)]
    out = {"type": el["type"], "id": el["id"]}
    if tags: out["tags"] = tags
    if el["type"] == "node":
        out["lat"], out["lon"] = round(el["lat"], 7), round(el["lon"], 7)
    elif el["type"] == "way":
        out["geometry"] = [pt(g) for g in el.get("geometry") or [] if g]
    else:
        out["members"] = [{"type": m["type"], "role": m.get("role", ""), **({"geometry": [pt(g) for g in m["geometry"] if g]} if m.get("geometry") else {})}
                          for m in el.get("members", [])]
    return out


def fetch(box, paused):
    body = urllib.parse.urlencode({"data": query(box)}).encode()
    for url in MIRRORS:
        if paused.get(url, 0) > time.time():
            continue
        try:
            req = urllib.request.Request(url, body, {"User-Agent": "open-st-louis/0.4 (tile snapshot script)"})
            data = json.loads(urllib.request.urlopen(req, timeout=180).read())
            if "runtime error" in (data.get("remark") or ""):
                raise RuntimeError(data["remark"][:120])
            return url, data
        except (urllib.error.URLError, RuntimeError, TimeoutError, json.JSONDecodeError) as e:
            print(f"    {urllib.parse.urlparse(url).netloc}: {e}", file=sys.stderr)
            paused[url] = time.time() + 120
    return None, None


def offline_area():
    """One polite request for a whole offline area (geo.AREAS), then split into cells."""
    import geo
    todo = [c for c in geo.PILOT_CELLS if not (ROOT / "data/tiles" / f"{c[0]}_{c[1]}.json").exists()]
    if not todo: return True
    print(geo.AREA, len(todo), "cells"); url, data = fetch(geo.PILOT_BOX, {})
    if not data: return False
    today = datetime.date.today().isoformat(); raw = ROOT / "data/raw/overpass" / today; raw.mkdir(parents=True, exist_ok=True)
    (raw / f"area-{geo.AREA}.json").write_text(json.dumps(data)); per = {c: [] for c in todo}
    for e in data["elements"]:
        g = [e] if e["type"] == "node" else [p for p in e.get("geometry", []) if p] or [p for m in e.get("members", []) for p in m.get("geometry") or [] if p]
        if not g: continue
        la, lo = [p["lat"] for p in g], [p["lon"] for p in g]
        for i in range(math.floor(min(la) / DY), math.floor(max(la) / DY) + 1):
            for j in range(math.floor(min(lo) / DX), math.floor(max(lo) / DX) + 1):
                if (i, j) in per: per[i, j].append(e)
    for (i, j), els in per.items():
        (ROOT / "data/tiles" / f"{i}_{j}.json").write_text(json.dumps({"snapshot": data.get("osm3s", {}).get("timestamp_osm_base"), "fetched": today, "server": url, "query_version": QUERY_VERSION,
            "license": "ODbL, (c) OpenStreetMap contributors", "elements": [trim(e) for e in els]}, separators=(",", ":")))
    have = sorted(p.stem for p in (ROOT / "data/tiles").glob("*_*.json"))
    (ROOT / "data/tiles/manifest.json").write_text(json.dumps({"query_version": QUERY_VERSION, "cells": have}, indent=0))
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("areas", nargs="*")
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"))
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--offline-area", action="store_true", help="the area named in OSTL_AREA, in one request")
    a = ap.parse_args()
    if a.offline_area:
        for k in range(10):
            if offline_area(): return
            time.sleep(40)
        sys.exit("servers busy, try later")
    if a.list or (not a.areas and not a.bbox):
        for k, v in AREAS.items(): print(f"{k:12s} {v}")
        return
    boxes = [AREAS[n] for n in a.areas if n in AREAS] + ([tuple(a.bbox)] if a.bbox else [])
    unknown = [n for n in a.areas if n not in AREAS]
    if unknown: sys.exit(f"Unknown area(s): {', '.join(unknown)}. Use --list or --bbox.")

    tiles = ROOT / "data" / "tiles"; tiles.mkdir(parents=True, exist_ok=True)
    today = datetime.date.today().isoformat()
    raw = ROOT / "data" / "raw" / "overpass" / today; raw.mkdir(parents=True, exist_ok=True)
    cells = sorted({(i, j) for s, w, n, e in boxes
                    for i in range(math.floor(s / DY), math.floor(n / DY) + 1)
                    for j in range(math.floor(w / DX), math.floor(e / DX) + 1)})
    paused, done, failed = {}, 0, []
    print(f"{len(cells)} cells")
    for i, j in cells:
        key = f"{i}_{j}"
        if (tiles / f"{key}.json").exists() and not a.refresh:
            continue
        print(f"  {key} ...", flush=True)
        url, data = fetch(cell_box(i, j), paused)
        if not data:
            failed.append(key); time.sleep(10); continue
        (raw / f"{key}.json").write_text(json.dumps(data))
        out = {"snapshot": data.get("osm3s", {}).get("timestamp_osm_base"), "fetched": today, "server": url,
               "query_version": QUERY_VERSION, "license": "ODbL, (c) OpenStreetMap contributors",
               "elements": [trim(e) for e in data.get("elements", [])]}
        (tiles / f"{key}.json").write_text(json.dumps(out, separators=(",", ":")))
        done += 1
        time.sleep(3)   # be polite to shared servers
    have = sorted(p.stem for p in tiles.glob("*_*.json"))
    (tiles / "manifest.json").write_text(json.dumps({"query_version": QUERY_VERSION, "cells": have}, indent=0))
    print(f"downloaded {done}, total {len(have)} cells in data/tiles")
    if failed:
        print(f"{len(failed)} failed (servers busy); run the same command again later: {' '.join(failed)}")


if __name__ == "__main__":
    main()
