"""Round landmarks fitted from their own lidar points, for shapes too small and steep for the 1 m grid.

  python scripts/landmarks.py     # after scripts/lidar.py; reads data/raw/lidar/, makes no downloads

For each entry in ROUND: find the centre that makes the points most circular, then take the median first-return
height in rings around it. Nothing is drawn by hand. Writes data/derived/landmarks.json.
"""
import datetime, json
import laspy
import numpy as np
from scipy.optimize import minimize
from geo import PILOT_CELLS
from lidar import NOISE, ROOT, footprints, to_local

ROUND = {"w42341614": {"name": "Old Courthouse", "radius": 10.3, "what": "dome and drum"}}   # radius: where the drum meets the roof
RINGS = [0, .75, 1.5, 2.25, 3, 3.75, 4.5, 5.25, 6, 6.75, 7.5, 8.25, 8.9, 9.6]


def main():
    man = json.loads((ROOT / "data/derived/lidar/manifest.json").read_text()); dx, dy = man["shift_east_north_m"]
    recs = {}
    for i, j in PILOT_CELLS: recs |= json.loads((ROOT / f"data/derived/lidar/{i}_{j}.json").read_text())["buildings"]
    polys = {b["key"]: b["poly"] for b in footprints(ROOT / "data/tiles")}; out = {}
    for key, L in ROUND.items():
        c = polys[key].centroid; pts = []
        for p in (ROOT / "data/raw/lidar" / man["dataset"]).glob("*.laz"):
            with laspy.open(p) as f:
                h = f.header; ax, ay = to_local(np.array([h.mins[0], h.maxs[0]]), np.array([h.mins[1], h.maxs[1]]))
                if ax[0] > c.x + 40 or ax[1] < c.x - 40 or ay[0] > c.y + 40 or ay[1] < c.y - 40: continue
                l = f.read()
            x, y = to_local(np.asarray(l.x), np.asarray(l.y)); x, y = x + dx, y + dy
            ok = (abs(x - c.x) < 40) & (abs(y - c.y) < 40) & (np.asarray(l.return_number) == 1) & ~np.isin(np.asarray(l.classification), NOISE)
            pts.append(np.c_[x[ok], y[ok], np.asarray(l.z)[ok] * man["z_metres_per_unit"] - recs[key]["g"]])
        x, y, z = np.concatenate(pts).T
        def spread(q):
            r = np.hypot(x - q[0], y - q[1]); k = r < L["radius"] + 4; ring = r[k].astype(int)
            return sum(np.abs(z[k][ring == n] - np.median(z[k][ring == n])).sum() for n in np.unique(ring)) / k.sum()
        top = z > np.percentile(z, 97)
        cx, cy = minimize(spread, (np.median(x[top]), np.median(y[top])), method="Nelder-Mead").x
        r = np.hypot(x - cx, y - cy); roof = float(np.median(z[(r > L["radius"] + 2) & (r < L["radius"] + 6)]))
        prof = [[0, round(float(z[r < 1].max()), 1)]]
        for a, b in zip(RINGS, RINGS[1:]):
            q = z[(r >= a) & (r < b)]
            if len(q): prof.append([round((a + b) / 2, 2), round(min(float(np.median(q)), prof[-1][1]), 1)])
        prof += [[round(prof[-1][0] + .15, 2), prof[-1][1]], [L["radius"], round(roof + .45 * (prof[-1][1] - roof), 1)], [L["radius"], round(roof, 1)]]
        out[key] = {"name": L["name"], "what": L["what"], "cx": round(cx, 2), "cy": round(cy, 2), "roof": round(roof, 1), "profile": prof, "points": int((r < L["radius"]).sum())}
        print(L["name"], out[key])
    (ROOT / "data/derived/landmarks.json").write_text(json.dumps({"dataset": man["dataset"], "made": datetime.date.today().isoformat(), "made_by": "scripts/landmarks.py", "round": out}, indent=1))


if __name__ == "__main__":
    main()
