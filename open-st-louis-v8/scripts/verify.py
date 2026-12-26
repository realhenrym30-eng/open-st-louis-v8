"""Checks to run before committing. Exits non-zero on errors.

  python scripts/verify.py
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
errors, warnings = [], []

# Evidence records need a claim, a source and a credit.
for p in sorted((ROOT / "evidence").glob("*.json")):
    try:
        r = json.loads(p.read_text())
    except json.JSONDecodeError as e:
        errors.append(f"{p.name}: not valid JSON ({e})"); continue
    miss = [k for k in ("claim", "url", "locator", "credit") if not r.get(k)]
    if miss: errors.append(f"{p.name}: missing {', '.join(miss)}")
    if not r.get("date_checked"): warnings.append(f"{p.name}: source not yet checked (date_checked is empty)")
    elif not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(r["date_checked"])): errors.append(f"{p.name}: date_checked must be YYYY-MM-DD")

# Snapshot tiles must match the manifest and carry a date.
tiles = ROOT / "data" / "tiles"
if (tiles / "manifest.json").exists():
    m = json.loads((tiles / "manifest.json").read_text())
    listed, present = set(m.get("cells", [])), {p.stem for p in tiles.glob("*_*.json")}
    for k in sorted(listed - present): errors.append(f"tiles: {k} listed in manifest but file missing")
    for k in sorted(present - listed): warnings.append(f"tiles: {k}.json not in manifest (run scripts/tiles.py to refresh it)")
    for k in sorted(present):
        t = json.loads((tiles / f"{k}.json").read_text())
        if not t.get("snapshot"): errors.append(f"tiles: {k} has no snapshot date")
        if not isinstance(t.get("elements"), list): errors.append(f"tiles: {k} has no elements list")

# The offline city needs every file it points to, with its source and date.
cf = ROOT / "data" / "city.json"
if cf.exists():
    cj = json.loads(cf.read_text()); lid, city = ROOT / "data" / "derived" / "lidar", ROOT / "data" / "city"
    for k in cj["cells"]:
        if not (tiles / f"{k}.json").exists(): errors.append(f"city: no snapshot tile {k}")
        if not (lid / f"{k}.json").exists(): errors.append(f"city: no lidar file {k}")
        elif not json.loads((lid / f"{k}.json").read_text()).get("dataset"): errors.append(f"city: lidar file {k} doesn't name its dataset")
        if not (city / "aerial" / f"{k}.jpg").exists(): errors.append(f"city: no aerial picture {k}")
    for f in ("ground.bin.gz", "ground.json", "far.jpg", "far.bin.gz", "far-trees.bin.gz", "water.json", "raised.json", "rail.json"):
        if not (city / f).exists(): errors.append(f"city: {f} missing")
    if not (lid / "manifest.json").exists(): errors.append("city: lidar manifest missing")
    elif not json.loads((lid / "manifest.json").read_text())["arch_check"]["agrees"]: warnings.append("city: lidar heights don't match the Arch's published height")
    for r in ("lidar-3dep.json", "aerial-naip.json"):
        if not (ROOT / "evidence" / r).exists(): errors.append(f"city: evidence/{r} missing")
    if not cj["lidar"].get("flown"): warnings.append("city: lidar flight dates unknown")

# Every hand-built landmark needs an evidence record.
for i in re.findall(r"^\s*\{ id: '([^']+)'", "\n".join(f.read_text() for f in sorted((ROOT / "viewer" / "landmarks").glob("*.js"))), re.M):
    if not (ROOT / "evidence" / f"landmark-{i}.json").exists(): errors.append(f"landmark {i}: no evidence record")

# Hand-entered building shapes must point at an evidence record.
of = ROOT / "data" / "overrides.json"
if of.exists():
    for k, o in json.loads(of.read_text()).items():
        if not o.get("src") or not (ROOT / "evidence" / str(o.get("evidence"))).exists(): errors.append(f"overrides: {k} needs src and an evidence record")

# The query in the viewer and the script must be the same.
js = (ROOT / "viewer" / "data.js").read_text()
sys.path.insert(0, str(ROOT / "scripts"))
from tiles import QUERY, QUERY_VERSION
js_query = "".join(re.findall(r"`([^`]*)`", js[js.index("export function query"):js.index("const MIRRORS")])).replace("${b}", "{b}")
if js_query != QUERY: errors.append("viewer/data.js query differs from scripts/tiles.py QUERY")
if f"QUERY_VERSION = {QUERY_VERSION}" not in js: errors.append("QUERY_VERSION differs between viewer/data.js and scripts/tiles.py")

for w in warnings: print("warning:", w)
for e in errors: print("ERROR:", e)
print("ok" if not errors else f"{len(errors)} error(s)")
sys.exit(1 if errors else 0)
