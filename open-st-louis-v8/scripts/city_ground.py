"""City-wide ground elevation and low-resolution aerial, one file each, so the whole city shows at once.

  python scripts/city_ground.py

data/city/ground.bin.gz : little-endian uint16 steps of 5 cm above DATUM, rows south to north, PER samples per map cell
                          (about 6.6 m), each row stored as differences from the sample before it, then gzipped.
data/city/far.jpg       : whole-city aerial, about 6 m per pixel, for the distance.
Lakes and rivers are levelled along their mapped shorelines (data/derived/ground/*.json), beds drawn 1.2 m lower.
"""
import datetime, gzip, io, json, pathlib, sys, time, urllib.parse
import numpy as np, shapely
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import Polygon
from geo import DX, DY, KX, KY, LAT0, LON0
from lidar import get

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEM = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"
NAIP = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer"
PER, DATUM = 84, 110.0
plan = json.loads((ROOT / "data/city-plan.json").read_text())["cells"]; ij = np.array([[int(v) for v in c.split("_")] for c in plan])
I0, J0 = ij.min(0) - 1; I1, J1 = ij.max(0) + 2; BOX = (I0 * DY, J0 * DX, I1 * DY, J1 * DX)      # one cell of plain land all round


def picture(url, box, w, h, extra, name, tries=8):
    raw = ROOT / "data/raw/city" / name; raw.parent.mkdir(parents=True, exist_ok=True)
    for k in range(tries):
        if raw.exists(): break
        try:
            s, we, n, e = box; data = get(f"{url}/exportImage?" + urllib.parse.urlencode({"bbox": f"{we:.8f},{s:.8f},{e:.8f},{n:.8f}", "bboxSR": 4326, "imageSR": 4326, "size": f"{w},{h}", "adjustAspectRatio": "false", "interpolation": "RSP_BilinearInterpolation", "f": "image", **extra}), tries=1)
            im = Image.open(io.BytesIO(data)); im.load(); assert im.size == (w, h), im.size; raw.write_bytes(data)
        except Exception as err: print("  retry", name, str(err)[:90], flush=True); time.sleep(4 + 4 * k)
    return Image.open(raw)


def ground():
    ny, nx = int(I1 - I0) * PER + 1, int(J1 - J0) * PER + 1; sy, sx = DY / PER, DX / PER; z = np.zeros((ny, nx), np.float32); T = 1000
    for a in range(0, ny, T):
        for b in range(0, nx, T):
            h, w = min(T, ny - a), min(T, nx - b); box = (BOX[0] + (a - .5) * sy, BOX[1] + (b - .5) * sx, BOX[0] + (a + h - .5) * sy, BOX[1] + (b + w - .5) * sx)
            z[a:a + h, b:b + w] = np.asarray(picture(DEM, box, w, h, {"format": "tiff", "pixelType": "F32"}, f"dem_{PER}_{I0}_{J0}_{a}_{b}.tif"), np.float32)[::-1]; print("ground", a, b, flush=True)
    bad = (z < 60) | (z > 400); z[bad] = np.median(z[~bad]); z = nd.gaussian_filter(z, .6)
    xs = (BOX[1] + np.arange(nx) * sx - LON0) * KX; ys = (BOX[0] + np.arange(ny) * sy - LAT0) * KY
    waters, river = [], []
    for f in sorted((ROOT / "data/derived/ground").glob("*.json")):
        for q in json.loads(f.read_text())["water"]: (river if "River" in (q["name"] or "") else waters).append(Polygon(q["outer"], q.get("holes") or []).buffer(0))
    def cells(p, pad):
        a, b, c, d = p.bounds; r0, r1 = np.searchsorted(ys, [b - pad, d + pad]); c0, c1 = np.searchsorted(xs, [a - pad, c + pad]); return slice(r0, r1), slice(c0, c1)
    big = shapely.union_all(river) if river else Polygon(); line = None
    if river:                                                 # the river falls steadily southward: one straight fit
        X, Y = np.meshgrid(xs[::6], ys[::6]); m = shapely.contains_xy(big.buffer(-30), X, Y); v = z[::6, ::6][m]; y = Y[m]; ok = np.ones(len(v), bool)
        for _ in range(5): line = np.polyfit(y[ok], v[ok], 1); ok = np.abs(np.polyval(line, y) - v) < 1.2
        print("river level", line)
    out = []
    for p, lv in [(q, "river") for q in getattr(big, "geoms", [big]) if not q.is_empty] + [(q, None) for q in waters]:
        sl = cells(p, 26); X, Y = np.meshgrid(xs[sl[1]], ys[sl[0]])
        if not X.size: continue
        inn = shapely.contains_xy(p, X, Y); Z = z[sl]; far = shapely.distance(p.boundary, shapely.points(X, Y)); near = far < 26
        L = np.polyval(line, Y) if lv else np.full_like(Y, float(np.percentile(Z[inn], 30)) if inn.any() else float(np.median(Z[far == far.min()])))
        Z[inn] = (L - np.minimum(1.2, far * .12))[inn]; ring = near & ~inn & (far < 15); Z[ring] = np.maximum(Z, L + np.minimum(far, 9) * .10)[ring]; z[sl] = Z
        if not lv: c = p.representative_point(); out.append([round(c.x, 1), round(c.y, 1), round(float(L.flat[0]) - DATUM, 2)])
    q = np.clip(np.round((z - DATUM) * 20), 0, 65535).astype(np.uint16); d = q.copy(); d[:, 1:] = q[:, 1:] - q[:, :-1]
    c = ROOT / "data/city"; c.mkdir(exist_ok=True); (c / "ground.bin.gz").write_bytes(gzip.compress(d.astype("<u2").tobytes(), 9))
    (c / "ground.json").write_text(json.dumps({"source": DEM, "dataset": "USGS 3DEP bare-earth elevation", "accessed": datetime.date.today().isoformat(), "made_by": "scripts/city_ground.py", "datum_m": DATUM, "unit_m": 0.05, "per": PER, "rows": [int(I0), int(I1)], "cols": [int(J0), int(J1)], "nx": nx, "ny": ny,
        "river": [float(line[0]), float(line[1]) - DATUM] if river else None, "waters": out}, separators=(",", ":")))
    print("ground", nx, ny, z.min(), z.max(), (c / "ground.bin.gz").stat().st_size // 1000, "kB")


def far():
    W, H = 96 * (J1 - J0), 96 * (I1 - I0); im = Image.new("RGB", (W, H)); s = 8        # 8 cells per request
    for a in range(0, I1 - I0, s):
        for b in range(0, J1 - J0, s):
            h, w = min(s, I1 - I0 - a), min(s, J1 - J0 - b); box = ((I1 - a - h) * DY, (J0 + b) * DX, (I1 - a) * DY, (J0 + b + w) * DX)
            im.paste(picture(NAIP, box, w * 96, h * 96, {"format": "jpg", "compressionQuality": 90, "bandIds": "0,1,2"}, f"far_{I0}_{J0}_{a}_{b}.jpg").convert("RGB"), (b * 96, a * 96)); print("far", a, b, flush=True)
    im.save(ROOT / "data/city/far.jpg", quality=74); print(im.size)


if __name__ == "__main__":
    for f in sys.argv[1:] or ["ground", "far"]: {"ground": ground, "far": far}[f]()
