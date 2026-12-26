"""Test scripts/lidar.py from end to end with an INVENTED point cloud in a temporary folder.

  python scripts/test_lidar.py [--keep FOLDER]

Nothing here describes real St. Louis buildings, and nothing is written to data/. The fake cloud is stored the way
USGS stores the real one (EPT folder of LAZ files, feet, tilted ground, 2 m off the map) and served over local HTTP.
"""
import argparse, functools, http.server, json, math, pathlib, subprocess, sys, tempfile, threading
import laspy
import numpy as np
from geo import KX, KY, LAT0, LON0, PILOT_CELLS, cell_of
from lidar import merc, ARCH_LATLON

FT = 0.3048
rng = np.random.default_rng(1)
box = lambda x, y, w, h, deg=0: [(x + a * math.cos(math.radians(deg)) - b * math.sin(math.radians(deg)), y + a * math.sin(math.radians(deg)) + b * math.cos(math.radians(deg)))
                                 for a, b in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]
circle = lambda x, y, r, n=48: [(x + r * math.cos(k / n * math.tau), y + r * math.sin(k / n * math.tau)) for k in range(n)]
turn = lambda x, y, cx, cy, deg: ((x - cx) * math.cos(math.radians(deg)) + (y - cy) * math.sin(math.radians(deg)), -(x - cx) * math.sin(math.radians(deg)) + (y - cy) * math.cos(math.radians(deg)))
ground = lambda x, y: 140 + 0.02 * x - 0.01 * y


def flat(x, y): u, v = turn(x, y, -300, 100, 17); return np.where((abs(u) < 20) & (abs(v) < 12), np.where((u > 5) & (u < 14) & (abs(v) < 5), 24.0, 20.0), np.nan)
def tower(x, y): u, v = turn(x, y, -200, 100, 17); return np.where((abs(u) < 35) & (abs(v) < 30), np.where((u < 5) & (abs(v) < 18), 110.0, 15.0), np.nan)
def dome(x, y): r = np.hypot(x + 60, y - 100); return np.where(r < 45, 12 + 30 * np.sqrt(np.clip(1 - (r / 45) ** 2, 0, 1)), np.nan)
def gable(x, y): u, v = turn(x, y, 60, 100, 40); return np.where((abs(u) < 20) & (abs(v) < 9), 8 + 6 * (1 - abs(v) / 9), np.nan)
def bowl(x, y): r = np.hypot((x + 200) / 1.2, y + 120); return np.where((r < 90) & (r > 45), 5 + (r - 45) * 0.6, np.nan)
def well(x, y): u, v = turn(x, y, 60, -100, 17); return np.where((abs(u) < 25) & (abs(v) < 25) & ~((abs(u) < 8) & (abs(v) < 8)), 30.0, np.nan)
def gone(x, y): return np.full(np.shape(x), np.nan)


CASES = {   # id: (surface, footprint, holes, tags)
    1: (flat, box(-300, 100, 40, 24, 17), [], {"building": "yes", "name": "TEST flat with penthouse"}),
    2: (tower, box(-200, 100, 70, 60, 17), [], {"building": "yes", "name": "TEST tower on podium", "height": "60"}),
    3: (dome, circle(-60, 100, 45), [], {"building": "yes", "name": "TEST dome"}),
    4: (gable, box(60, 100, 40, 18, 40), [], {"building": "yes", "name": "TEST gable"}),
    5: (bowl, [((x + 200) * 1.2 - 200, y) for x, y in circle(-200, -120, 90)], [[((x + 200) * 1.2 - 200, y) for x, y in circle(-200, -120, 45)]], {"building": "stadium", "name": "TEST bowl"}),
    6: (well, box(60, -100, 50, 50, 17), [], {"building": "yes", "name": "TEST light well"}),
    7: (gone, box(160, 0, 30, 30), [], {"building": "yes", "name": "TEST built after the flight", "building:levels": "6"}),
}


def make(folder, tile_dir):
    x, y = rng.uniform(-420, 260, 1_400_000), rng.uniform(-260, 240, 1_400_000)
    z, cls = ground(x, y) + rng.normal(0, .04, x.size), np.full(x.size, 2)
    for f, *_ in CASES.values():
        h = f(x, y); on = ~np.isnan(h); z[on] = h[on]; cls[on] = 1; z[on] += [ground(*np.mean(CASES[k][1], axis=0)) for k in CASES if CASES[k][0] is f][0] + rng.normal(0, .05, on.sum())
    ret = np.ones(x.size, int); ret[rng.random(x.size) < .05] = 2; z[(ret == 2) & (cls == 1)] -= 5
    bird = rng.integers(0, x.size, 40); z[bird] += 300; cls[bird] = 18
    ax, ay = (ARCH_LATLON[1] - LON0) * KX, (ARCH_LATLON[0] - LAT0) * KY          # Arch top, for the unit check
    gx, gy = rng.uniform(ax - 60, ax + 60, 20000), rng.uniform(ay - 60, ay + 60, 20000); tx = rng.uniform(ax - 3, ax + 3, 200)
    x = np.r_[x, gx, tx]; y = np.r_[y, gy, np.full(200, ay)]; z = np.r_[z, ground(gx, gy), np.full(200, ground(ax, ay) + 192.0)]
    cls = np.r_[cls, np.full(20000, 2), np.ones(200, int)]; ret = np.r_[ret, np.ones(20200, int)]
    lon, lat = LON0 + (x + 2) / KX, LAT0 + (y - 1) / KY                            # 2 m east, 1 m south of the map
    mx, my = np.radians(lon) * 6378137, np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * 6378137
    x0, y0 = merc(LAT0, LON0); half = 2048
    b = [x0 - half, y0 - half, -half, x0 + half, y0 + half, half]
    (folder / "ept-data").mkdir(parents=True); (folder / "ept-hierarchy").mkdir()
    info = {"bounds": b, "boundsConforming": b, "dataType": "laszip", "span": 128, "srs": {"authority": "EPSG", "horizontal": "3857"}}
    (folder / "ept.json").write_text(json.dumps(info))
    deep = rng.random(x.size) > .3; col, row = ((mx - b[0]) // half).astype(int), ((my - b[1]) // half).astype(int); lev = (z / FT > 0).astype(int)
    groups = {"0-0-0-0": ~deep, **{f"1-{i}-{j}-{k}": deep & (col == i) & (row == j) & (lev == k) for i in (0, 1) for j in (0, 1) for k in (0, 1)}}
    counts = {}
    for k, m in groups.items():
        if not m.any(): continue
        las = laspy.LasData(laspy.LasHeader(point_format=6, version="1.4")); las.header.scales = [.01] * 3; las.header.offsets = [round(x0), round(y0), 0]
        las.x, las.y, las.z = mx[m], my[m], z[m] / FT
        las.classification, las.return_number, las.number_of_returns = cls[m], ret[m], np.maximum(ret[m], 1)
        las.gps_time = np.full(m.sum(), 2.0e8); las.write(folder / "ept-data" / f"{k}.laz"); counts[k] = int(m.sum())
    page = {k: v for k, v in counts.items() if k != "1-0-0-1"}
    (folder / "ept-hierarchy" / "0-0-0-0.json").write_text(json.dumps({**page, "1-0-0-1": -1}))       # paged, like the real ones
    (folder / "ept-hierarchy" / "1-0-0-1.json").write_text(json.dumps({"1-0-0-1": counts["1-0-0-1"]}))

    tile_dir.mkdir(parents=True); cells = {c: [] for c in PILOT_CELLS}
    ll = lambda r: [[round(LAT0 + q / KY, 7), round(LON0 + p / KX, 7)] for p, q in r + r[:1]]
    for i, (_, ring, holes, tags) in CASES.items():
        g = ll(ring)
        e = {"type": "way", "id": i, "tags": tags, "geometry": g} if not holes else {"type": "relation", "id": i, "tags": {"type": "multipolygon", **tags},
            "members": [{"type": "way", "role": "outer", "geometry": g[:20]}, {"type": "way", "role": "outer", "geometry": g[19:][::-1]}, {"type": "way", "role": "inner", "geometry": ll(holes[0])}]}
        cells[cell_of(*g[0])].append(e)
    for (i, j), el in cells.items(): (tile_dir / f"{i}_{j}.json").write_text(json.dumps({"snapshot": "TEST", "elements": el}))
    (tile_dir / "manifest.json").write_text(json.dumps({"cells": [f"{i}_{j}" for i, j in PILOT_CELLS]}))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--keep", type=pathlib.Path); keep = ap.parse_args().keep
    root = keep or pathlib.Path(tempfile.mkdtemp()); src = root / "TEST_CLOUD"
    make(src, root / "data" / "tiles")
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root))); threading.Thread(target=srv.serve_forever, daemon=True).start()
    here = pathlib.Path(__file__).parent
    subprocess.run([sys.executable, str(here / "lidar.py"), "--root", str(root), "--source", f"http://127.0.0.1:{srv.server_port}/TEST_CLOUD"], check=True)
    got = {}
    for p in (root / "data/derived/lidar").glob("*_*.json"): got |= json.loads(p.read_text())["buildings"]
    man = json.loads((root / "data/derived/lidar/manifest.json").read_text()); bad = []
    def want(name, ok, seen): print(("ok   " if ok else "FAIL ") + name + f"  ({seen})"); bad.extend([] if ok else [name])
    near = lambda a, b, t=.4: abs(a - b) <= t
    from shapely.geometry import Polygon
    A = lambda L: sum(Polygon(r[0], r[1:]).area for r in L["rings"])
    tops = lambda k: [l["top"] for l in got[k].get("layers", [])]
    want("feet recognised", near(man["z_metres_per_unit"], FT, 1e-6), man["arch_check"])
    want("shift undone", man["shift_east_north_m"] == [-2, 1], man["shift_east_north_m"])
    want("flight date read", man["flown"] and man["flown"][0].startswith("2018"), man["flown"])
    want("flat roof + penthouse", len(tops("w1")) == 2 and near(tops("w1")[0], 20) and near(tops("w1")[1], 24) and abs(A(got["w1"]["layers"][1]) - 90) < 25, tops("w1"))
    want("tower on podium", len(tops("w2")) == 2 and near(tops("w2")[0], 15) and near(tops("w2")[1], 110) and abs(A(got["w2"]["layers"][1]) - 1440) < 110, (tops("w2"), A(got["w2"]["layers"][1]) if len(tops("w2")) > 1 else None))
    want("dome kept as surface", got["w3"]["t"] == "surface" and near(got["w3"]["h"], 42, .6), (got["w3"]["t"], got["w3"].get("h")))
    want("gable kept as surface", got["w4"]["t"] == "surface" and near(got["w4"]["h"], 14, .7), (got["w4"]["t"], got["w4"].get("h")))
    want("bowl kept as surface", got["r5.0"]["t"] == "surface" and near(got["r5.0"]["h"], 32, 1), (got["r5.0"]["t"], got["r5.0"].get("h")))
    want("split outline joined", [k for k in got if k.startswith("r5")] == ["r5.0"], [k for k in got if k.startswith("r5")])
    want("light well cut out", len(tops("w6")) == 1 and "rings" in got["w6"]["layers"][0] and near(tops("w6")[0], 30) and abs(A(got["w6"]["layers"][0]) - 2244) < 90, tops("w6"))
    want("missing building left to OSM", got["w7"]["t"] == "absent", got["w7"])
    srv.shutdown(); print("all passed" if not bad else f"{len(bad)} failed"); sys.exit(bool(bad))


if __name__ == "__main__":
    main()
