"""Bake one aerial mosaic for the pilot, draped by the viewer on the ground and on roofs.

  python scripts/imagery.py [--size 4096]

Tries, in order (both USGS, public domain):
  1. imagery.nationalmap.gov USGSNAIPImagery, about 0.6 m pixels
  2. basemap.nationalmap.gov USGSImageryOnly cached tiles, zoom 16, about 1.9 m pixels here (soft on roofs)
Writes data/imagery/<area>.jpg, data/imagery/<area>.json and evidence/aerial-naip.json. The picture is evenly
spaced in latitude and longitude and covers exactly geo.PILOT_BOX. Colours are not changed here; the viewer tones them.
"""
import argparse, datetime, io, json, math, pathlib, time, urllib.parse
import numpy as np
from PIL import Image
from geo import AREA, KX, KY, PILOT_BOX
from lidar import get

ROOT = pathlib.Path(__file__).resolve().parent.parent
NAIP = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer"
CACHE = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer"


def from_naip(W, H, chunk=1024):
    s, w, n, e = PILOT_BOX; out = Image.new("RGB", (W, H))
    for y in range(0, H, chunk):
        for x in range(0, W, chunk):
            cw, ch = min(chunk, W - x), min(chunk, H - y)
            box = (w + (e - w) * x / W, n - (n - s) * (y + ch) / H, w + (e - w) * (x + cw) / W, n - (n - s) * y / H)
            q = urllib.parse.urlencode({"bbox": ",".join(f"{v:.8f}" for v in box), "bboxSR": 4326, "imageSR": 4326, "size": f"{cw},{ch}",
                                        "format": "jpg", "compressionQuality": 92, "adjustAspectRatio": "false", "bandIds": "0,1,2", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
            part = ROOT / "data" / "raw" / "imagery" / f"exact_{AREA}_{W}_{x}_{y}.jpg"; part.parent.mkdir(parents=True, exist_ok=True)
            for k in range(12):                       # this service often times out; finished pieces are kept
                if part.exists(): break
                try:
                    data = get(f"{NAIP}/exportImage?{q}", tries=1); im = Image.open(io.BytesIO(data)); im.load()
                    if im.size != (cw, ch): raise ValueError(f"asked for {cw}x{ch}, got {im.size}")
                    part.write_bytes(data); print("  piece", x, y, flush=True)
                except Exception as err:
                    print("  retry", x, y, err, flush=True); time.sleep(5 + 5 * k)
            im = Image.open(part).convert("RGB")
            out.paste(im, (x, y))
    if np.asarray(out.resize((64, 64))).std() < 4: raise ValueError("the service sent a blank picture")
    return out


def from_tiles(W, H, z=16):
    s, w, n, e = PILOT_BOX; N = 2 ** z * 256
    px = lambda lon: (lon + 180) / 360 * N
    py = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * N
    x0, x1, y0, y1 = int(px(w) // 256), int(px(e) // 256), int(py(n) // 256), int(py(s) // 256)
    big = Image.new("RGB", ((x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256))
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            big.paste(Image.open(io.BytesIO(get(f"{CACHE}/tile/{z}/{ty}/{tx}"))).convert("RGB"), ((tx - x0) * 256, (ty - y0) * 256))
    # Over this small box Mercator rows are straight to well under a pixel, so one resize is enough.
    return big.resize((W, H), Image.LANCZOS, box=(px(w) - x0 * 256, float(py(n)) - y0 * 256, px(e) - x0 * 256, float(py(s)) - y0 * 256))


def flight_days():
    """Days the photos under the pilot were taken, from the service's own catalogue."""
    s, w, n, e = PILOT_BOX
    q = urllib.parse.urlencode({"where": "Category=1", "geometry": f"{w},{s},{e},{n}", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                                "spatialRel": "esriSpatialRelIntersects", "outFields": "acquisition_date", "returnGeometry": "false", "f": "json"})
    try:
        ms = [f["attributes"]["acquisition_date"] for f in json.loads(get(f"{NAIP}/query?{q}"))["features"]]
        days = sorted({datetime.datetime.fromtimestamp(m / 1000, datetime.UTC).date().isoformat() for m in ms if m})
        return [days[0], days[-1]] if days else None
    except Exception as err: print("  flight date not found:", err); return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--size", type=int, help="width in pixels; the default is 4096 or less at 0.6 m per pixel, and works on phones")
    a = ap.parse_args(); s, w, n, e = PILOT_BOX
    W = a.size or min(4096, round((e - w) * KX / 0.6 / 64) * 64); H = round(W * (n - s) * KY / ((e - w) * KX))
    try: im, url, native = from_naip(W, H), NAIP, "about 0.6 m"
    except Exception as err:
        print(f"imagery.nationalmap.gov not usable ({err}); using the coarser cached tiles"); im, url, native = from_tiles(W, H), CACHE, "about 1.9 m (zoom 16 tiles)"
    flown = flight_days() if url == NAIP else None
    folder = ROOT / "data" / "imagery"; folder.mkdir(parents=True, exist_ok=True); today = datetime.date.today().isoformat()
    im.save(folder / f"{AREA}.jpg", quality=86, progressive=True)
    (folder / f"{AREA}.json").write_text(json.dumps({"file": f"{AREA}.jpg", "box_swne": PILOT_BOX, "size": [W, H], "metres_per_pixel": round((e - w) * KX / W, 2),
        "source_pixels": native, "url": url, "credit": "Aerial imagery: USGS The National Map, USDA NAIP (public domain)", "downloaded": today,
        "flown": flown, "made_by": "scripts/imagery.py"}, indent=1))
    if AREA == "downtown": (ROOT / "evidence" / "aerial-naip.json").write_text(json.dumps({"claim": "Ground and roof pictures in the Downtown pilot come from USGS / USDA NAIP aerial imagery.",
        "url": url, "locator": f"Pilot box in data/imagery/pilot.json; flown {' to '.join(flown) if flown else 'needs checking'}", "credit": "USGS The National Map; USDA NAIP",
        "date_checked": today, "used_in": "viewer/main.js", "status": "checked" if flown else "needs checking"}, indent=2) + "\n")
    print(f"{AREA}.jpg {W}x{H}, {(folder / (AREA + '.jpg')).stat().st_size / 1e6:.1f} MB from {url}")


if __name__ == "__main__":
    main()
