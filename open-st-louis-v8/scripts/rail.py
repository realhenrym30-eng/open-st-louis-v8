"""MetroLink and the Loop Trolley: tracks, stations and the two lines' routes, from OpenStreetMap (ODbL).

  python scripts/rail.py     # reads data/raw/rail.json, writes data/city/rail.json
Routes follow the main tracks between the ends of each line inside the mapped area, one path per direction.
"""
import heapq, json, math, pathlib
from geo import KX, KY, LAT0, LON0

ROOT = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((ROOT / "data/raw/rail.json").read_text()); xy = lambda p: (round((p["lon"] - LON0) * KX, 1), round((p["lat"] - LAT0) * KY, 1))
ways = [(e["id"], e["tags"], [xy(p) for p in e["geometry"]]) for e in d["elements"] if e["type"] == "way"]
G = {}
for i, t, p in ways:
    if t.get("service") in ("yard", "spur", "siding"): continue
    f = 1 if t.get("bridge") else 2 if t.get("tunnel") else 0
    for a, b in zip(p, p[1:]):
        L = math.dist(a, b) * (6 if t.get("service") == "crossover" else 1); G.setdefault((t["railway"], a), []).append((b, L, f)); G.setdefault((t["railway"], b), []).append((a, L, f))
S = {}
for e in d["elements"]:
    if e["type"] == "node" and e["tags"].get("name") and (e["tags"].get("station") == "light_rail" or e["tags"].get("light_rail") == "yes" or e["tags"].get("tram") == "yes" or e["tags"].get("railway") in ("station", "stop", "halt")): S.setdefault(e["tags"]["name"], []).append(xy(e))
S = {k: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in S.items()}


def near(kind, p): return min((k for k in G if k[0] == kind), key=lambda k: math.dist(k[1], p))


def route(kind, a, b, avoid=frozenset()):
    a, b = near(kind, a), near(kind, b); D = {a: 0}; back = {}; Q = [(0, a)]
    while Q:
        c, k = heapq.heappop(Q)
        if k == b: break
        if c > D.get(k, 1e18): continue
        for q, L, f in G[k]:
            n = (kind, q); w = c + L * (4 if (k[1], q) in avoid or (q, k[1]) in avoid else 1)
            if w < D.get(n, 1e18): D[n] = w; back[n] = (k, f); heapq.heappush(Q, (w, n))
    out, k = [], b
    while k != a: p, f = back[k]; out.append((*k[1], f)); k = p
    out.append((*a[1], out[-1][2])); return out[::-1]


def stops(path, names):
    cum = [0]
    for a, b in zip(path, path[1:]): cum.append(cum[-1] + math.dist(a[:2], b[:2]))
    o = []
    for n in names:
        if n not in S: print("no", n); continue
        i = min(range(len(path)), key=lambda i: math.dist(path[i][:2], S[n]))
        if math.dist(path[i][:2], S[n]) < 160: o.append([round(cum[i], 1), n])
    return sorted(o)


COMMON = ["Forest Park-DeBaliviere", "Central West End", "Cortex", "Grand", "Union Station", "Civic Center", "Stadium", "8th & Pine", "Convention Center", "Laclede's Landing", "East Riverfront", "5th & Missouri", "Emerson Park", "Jackie Joyner-Kersee Center", "Washington Park"]
RED = ["Lambert Airport Terminal 1", "Lambert Airport Terminal 2", "North Hanley", "UMSL North", "UMSL South", "Rock Road", "Wellston", "Delmar Loop"] + COMMON
BLUE = ["Shrewsbury-Lansdowne I-44", "Sunnen", "Maplewood-Manchester", "Brentwood I-64", "Richmond Heights", "Clayton", "Forsyth", "University City-Big Bend", "Skinker"] + COMMON
TRAM = ["Missouri History Museum/Forest Park", "Forest Park - DeBaliviere MetroLink", "Crossroads School", "Delmar & DeBaliviere", "Hamilton Avenue", "Delmar Loop Metrolink", "The Pageant", "City Limit", "Leland Avenue", "University City Library"]
lines = []
for name, color, kind, names in (("Red Line", "#d1232a", "light_rail", RED), ("Blue Line", "#1f6fb5", "light_rail", BLUE), ("Loop Trolley", "#8b1f28", "tram", TRAM)):
    one = route(kind, S[names[0]], S[names[-1]]); used = frozenset((a[:2], b[:2]) for a, b in zip(one, one[1:])); two = route(kind, S[names[-1]], S[names[0]], used)
    lines.append({"name": name, "color": color, "kind": kind, "paths": [one, two], "stops": [stops(one, names), stops(two, names)]}); print(name, len(one), len(two), round(sum(math.dist(a[:2], b[:2]) for a, b in zip(one, one[1:])) / 1000, 1), "km", len(lines[-1]["stops"][0]), "stops")
tracks = [{"k": 1 if t["railway"] == "tram" else 0, "b": 1 if t.get("bridge") else 0, "p": p} for i, t, p in ways if not t.get("tunnel")]
stations = [{"name": n, "at": [round(v, 1) for v in S[n]]} for n in dict.fromkeys(RED + BLUE) if n in S]
(ROOT / "data/city/rail.json").write_text(json.dumps({"license": "ODbL, (c) OpenStreetMap contributors", "made_by": "scripts/rail.py", "tracks": tracks, "stations": stations, "lines": lines}, separators=(",", ":"))); print(len(tracks), "tracks", (ROOT / "data/city/rail.json").stat().st_size // 1000, "kB")
