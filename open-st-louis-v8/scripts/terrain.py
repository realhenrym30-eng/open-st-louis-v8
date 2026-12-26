"""Ground elevation for one area, from the USGS 3DEP elevation service (public domain).

  OSTL_AREA=forest-park python scripts/terrain.py

Writes data/derived/terrain/<area>.json (grid, datum, water levels) and <area>.bin: little-endian uint16 centimetres
above the datum, rows south to north, first the ground (about 8 m apart), then the wider land level (every 4th sample)
that raised roads in lidar.py are measured from. Lakes and rivers are levelled, with the bed drawn 1.2 m lower (illustrative).
"""
import datetime, io, json, pathlib, urllib.parse
import numpy as np, shapely
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import Polygon
from geo import AREA, KX, KY, LAT0, LON0, PILOT_BOX
from lidar import get

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"
STEP, WIDE = 8, 4


def fetch(nx, ny):
    """Samples centred on grid points: ask for a picture half a step larger all round."""
    s, w, n, e = PILOT_BOX; hx, hy = (e - w) / (nx - 1) / 2, (n - s) / (ny - 1) / 2
    raw = ROOT / "data/raw/terrain" / f"{AREA}_{nx}_{ny}.tif"; raw.parent.mkdir(parents=True, exist_ok=True)
    if not raw.exists():
        q = urllib.parse.urlencode({"bbox": f"{w-hx:.8f},{s-hy:.8f},{e+hx:.8f},{n+hy:.8f}", "bboxSR": 4326, "imageSR": 4326, "size": f"{nx},{ny}", "format": "tiff", "pixelType": "F32", "adjustAspectRatio": "false", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
        raw.write_bytes(get(f"{URL}/exportImage?{q}"))
    z = np.asarray(Image.open(raw), np.float32)
    if z.shape != (ny, nx) or not (60 < np.median(z) < 300): raise SystemExit(f"unexpected elevation picture {z.shape} median {np.median(z)}")
    return z[::-1].copy()


def main():
    s, w, n, e = PILOT_BOX; x0, x1, y0, y1 = (w - LON0) * KX, (e - LON0) * KX, (s - LAT0) * KY, (n - LAT0) * KY
    nx, ny = round((x1 - x0) / STEP) + 1, round((y1 - y0) / STEP) + 1; z = fetch(nx, ny); z = np.where(z < 60, np.median(z), z)
    z = nd.gaussian_filter(z, .8); land = nd.median_filter(z, 21)
    X, Y = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(y0, y1, ny)); P = shapely.points(X, Y); levels = []
    f = ROOT / "data/derived/ground" / f"{AREA}.json"
    for q in json.loads(f.read_text())["water"] if f.exists() else []:
        p = Polygon(q["outer"], q.get("holes") or []).buffer(0); shapely.prepare(p); m = shapely.contains(p, P)
        if not m.any(): m = np.zeros_like(m); c = p.representative_point(); m[int(np.clip(round((c.y - y0) / (y1 - y0) * (ny - 1)), 0, ny - 1)), int(np.clip(round((c.x - x0) / (x1 - x0) * (nx - 1)), 0, nx - 1))] = True
        lv = float(np.percentile(z[m], 30)); levels.append(lv)
        # Shape the bank by distance from the mapped shoreline, so the water's edge falls on it and not on grid steps.
        ring = np.argwhere(nd.binary_dilation(m, iterations=3)); far = shapely.distance(p.boundary, P[tuple(ring.T)]); at = tuple(ring.T); wet = m[at]
        z[at] = np.where(wet, lv - np.minimum(1.2, far * .14), np.where(far < 14, np.maximum(z[at], lv + np.minimum(far, 9) * .10), z[at]))
    datum = float(np.floor(z.min())); L = land[::WIDE, ::WIDE]; pack = lambda a: np.clip(np.round((a - datum) * 100), 0, 65535).astype("<u2")
    out = ROOT / "data/derived/terrain"; out.mkdir(parents=True, exist_ok=True); (out / f"{AREA}.bin").write_bytes(pack(z).tobytes() + pack(L).tobytes())
    (out / f"{AREA}.json").write_text(json.dumps({"source": URL, "dataset": "USGS 3DEP bare-earth elevation", "accessed": datetime.date.today().isoformat(), "made_by": "scripts/terrain.py", "smoothing": "gaussian, about 6 m", "datum_m": datum,
        "x0": round(x0, 3), "y0": round(y0, 3), "x1": round(x1, 3), "y1": round(y1, 3), "nx": nx, "ny": ny, "wide": WIDE, "lnx": L.shape[1], "lny": L.shape[0], "water_levels": [round(v - datum, 2) for v in levels]}))
    print(AREA, nx, ny, "ground", round(float(z.min()), 1), "to", round(float(z.max()), 1), "m;", len(levels), "waters")


if __name__ == "__main__": main()
