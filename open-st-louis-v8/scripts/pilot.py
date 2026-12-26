"""Build the whole Downtown pilot: footprints, lidar roofs, aerial mosaic, then check it.

  pip install -r scripts/requirements.txt
  python scripts/pilot.py --check   # only test that the servers can be reached
  python scripts/pilot.py           # build (safe to run again: finished downloads are kept)
  OSTL_AREA=bevo python scripts/pilot.py    # another area from geo.AREAS

Writes data/pilot.json, which switches the viewer to the offline pilot. Commit data/ and evidence/ afterwards.
"""
import argparse, datetime, json, pathlib, subprocess, sys, urllib.error, urllib.request
from geo import AREA, PILOT_CELLS

ROOT = pathlib.Path(__file__).resolve().parent.parent
NEED = {"footprints (one is enough)": ["https://overpass-api.de/api/status", "https://overpass.private.coffee/api/status", "https://maps.mail.ru/osm/tools/overpass/api/status"],
        "lidar": ["https://usgs-lidar-public.s3.amazonaws.com/?list-type=2&max-keys=1"],
        "imagery (one is enough, first is sharper)": ["https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer?f=json",
                                                       "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer?f=json"]}


def reach():
    good = True
    for what, urls in NEED.items():
        ok = []
        for u in urls:
            try: urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "open-st-louis/0.5"}), timeout=25).read(200); ok.append(True); r = "ok"
            except Exception as e: ok.append(False); r = str(getattr(e, "reason", e))
            print(f"  {what:42s} {u.split('/')[2]:38s} {r}")
        good &= any(ok)
    return good


def run(*c): subprocess.run([sys.executable, *c], cwd=ROOT, check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true"); ap.add_argument("--assemble", action="store_true", help="data is already there: only write pilot.json and verify"); a = ap.parse_args()
    if a.assemble: return assemble()
    if not reach(): sys.exit("Some servers can't be reached. Nothing was built.")
    if a.check: return
    for _ in range(4):                                  # public Overpass servers are often busy
        run("scripts/tiles.py", *(["pilot"] if AREA == "downtown" else ["--offline-area"]))
        missing = [c for c in PILOT_CELLS if not (ROOT / "data/tiles" / f"{c[0]}_{c[1]}.json").exists()]
        if not missing: break
    if missing: sys.exit(f"{len(missing)} footprint cells still missing. Run this again later.")
    run("scripts/lidar.py"); [run("scripts/landmarks.py")] if AREA == "downtown" else None; run("scripts/imagery.py"); assemble()


def assemble():
    """data/pilot.json lists every area that has all its files; also the outlines the landmark models need."""
    import geo
    D = ROOT / "data"; lid = json.loads((D / "derived/lidar/manifest.json").read_text()); areas = []
    for k, (name, I, J) in geo.AREAS.items():
        cells = [f"{i}_{j}" for i in I for j in J]; pic = D / "imagery" / f"{k}.json"
        if not pic.exists() or any(not (D / f"tiles/{c}.json").exists() or not (D / f"derived/lidar/{c}.json").exists() for c in cells): print("  not complete, left out:", k); continue
        img = json.loads(pic.read_text()); areas.append({"id": k, "name": name, "box_swne": img["box_swne"], "cells": cells, "imagery": {q: img[q] for q in ("file", "credit", "flown")}})
    (D / "pilot.json").write_text(json.dumps({"name": "Offline areas", "made": datetime.date.today().isoformat(), "lidar": {k: lid[k] for k in ("dataset", "url", "flown")}, "areas": areas}, indent=1))
    outlines(); run("scripts/verify.py")


def outlines():
    """Footprints for landmark models that follow them closely, turned to the model's own axes."""
    import math, re
    from geo import KX, KY, LAT0, LON0, assemble as join
    out, want = {}, {}
    for line in "\n".join(p.read_text() for p in sorted((ROOT / "viewer/landmarks").glob("*.js"))).splitlines():
        if not re.search(r"\bid: '", line): continue
        k, a, d = re.search(r"keys: \[([^\]]+)\]", line), re.search(r"at: \[([-\d.]+), ([-\d.]+)\]", line), re.search(r"deg: ([-\d.]+)", line)
        for key in re.findall(r"'([^']+)'", k[1]) if k else []: want[key] = (float(a[1]), float(a[2]), float(d[1]))
    for p in (ROOT / "data/tiles").glob("*_*.json"):
        for e in json.loads(p.read_text())["elements"]:
            key = f"w{e['id']}" if e["type"] == "way" else f"r{e['id']}.0"
            if key not in want or key in out: continue
            g = e["geometry"] if e["type"] == "way" else join([m["geometry"] for m in e["members"] if m["role"] == "outer" and m.get("geometry")])[0]
            x0, y0, t = want[key]; c, s = math.cos(math.radians(t)), math.sin(math.radians(t)); pts = [((lo - LON0) * KX - x0, (la - LAT0) * KY - y0) for la, lo in g[:-1]]
            ring = [[round(x * c + y * s, 2), round(-x * s + y * c, 2)] for x, y in pts]
            if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) < 0: ring.reverse()
            out[key] = {"outer": ring, "world": [[round((lo - LON0) * KX, 1), round((la - LAT0) * KY, 1)] for la, lo in g[:-1]]}
    (ROOT / "data/derived/landmark-footprints.json").write_text(json.dumps(out, separators=(",", ":"))); print("landmark outlines:", sorted(out), "missing:", sorted(set(want) - set(out)))


if __name__ == "__main__":
    main()
