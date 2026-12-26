"""One aerial picture per map cell, 640 px (about 0.87 m per pixel), from USDA NAIP through The National Map (public domain).

  python scripts/city_aerial.py     # data/city/aerial/<cell>.jpg; finished pieces are kept, so it can be run again
Fetched as 2 x 2 cells at a time from the same service as imagery.py; colours are not changed here.
"""
import concurrent.futures as cf, sys
from geo import DX, DY
from city_ground import I0, J0, NAIP, ROOT, picture, plan

N = 640; out = ROOT / "data/city/aerial"; out.mkdir(parents=True, exist_ok=True)


def block(ab):
    a, b = ab; todo = [(i, j) for i in (a, a + 1) for j in (b, b + 1) if f"{i}_{j}" in plan and not (out / f"{i}_{j}.jpg").exists()]
    if not todo: return 0
    try: im = picture(NAIP, (a * DY, b * DX, (a + 2) * DY, (b + 2) * DX), 2 * N, 2 * N, {"format": "jpg", "compressionQuality": 92, "bandIds": "0,1,2"}, f"cell_{N}_{a}_{b}.jpg", 6).convert("RGB")
    except Exception as e: print("failed", a, b, str(e)[:80], flush=True); return 0
    for i, j in todo: im.crop(((j - b) * N, (a + 1 - i) * N, (j - b + 1) * N, (a + 2 - i) * N)).save(out / f"{i}_{j}.jpg", quality=80)
    return len(todo)


if __name__ == "__main__":
    B = sorted({(i - (i - I0) % 2, j - (j - J0) % 2) for i, j in (map(int, c.split("_")) for c in plan)})
    with cf.ThreadPoolExecutor(3) as ex: n = sum(ex.map(block, B))
    have = len(list(out.glob("*.jpg"))); print(n, "new,", have, "of", len(plan)); sys.exit(have < len(plan))
