"""Shared map constants. Must match viewer/geometry.js and viewer/data.js."""
import math, os

LAT0, LON0 = 38.627, -90.191                     # origin: downtown St. Louis
KX = 111320 * math.cos(math.radians(LAT0))      # metres per degree of longitude here
KY = 110950                                     # metres per degree of latitude
DY, DX = 0.005, 0.0064                          # cell size in degrees (about 555 m square)


def xy(lat, lon):
    """Local metres east and north of the origin."""
    return [round((lon - LON0) * KX, 1), round((lat - LAT0) * KY, 1)]


def cell_of(lat, lon):
    return math.floor(lat / DY), math.floor(lon / DX)


def cell_box(i, j):
    """south, west, north, east"""
    return i * DY, j * DX, (i + 1) * DY, (j + 1) * DX


# Offline areas: rows (south to north) and columns (west to east) of cells.
# Scripts work on one area at a time, chosen with the OSTL_AREA environment variable.
AREAS = {
    "downtown": ("Downtown and the Arch", range(7723, 7728), range(-14096, -14090)),
    "forest-park": ("Forest Park, the Zoo and Hi-Pointe", range(7725, 7731), range(-14111, -14104)),
    "cwe": ("Central West End", range(7726, 7732), range(-14106, -14101)),
    "tower-grove": ("Tower Grove Park and the Botanical Garden", range(7720, 7724), range(-14108, -14100)),
    "compton-hill": ("Compton Hill", range(7721, 7724), range(-14101, -14098)),
    "south-grand": ("Midtown and Grand Center", range(7725, 7730), range(-14101, -14096)),
    "clayton-washu": ("Clayton and Washington University", range(7728, 7732), range(-14118, -14109)),
    "ladue": ("Ladue Horton Watkins High School", range(7726, 7729), range(-14126, -14122)),
    "soulard": ("Soulard, Benton Park and the breweries", range(7717, 7723), range(-14099, -14093)),
    "north-grand": ("Hyde Park and the North Grand water towers", range(7731, 7736), range(-14097, -14092)),
    "near-north": ("Near North Side", range(7727, 7730), range(-14097, -14092)),
    "the-ville": ("The Ville", range(7731, 7734), range(-14103, -14098)),
    "dutchtown": ("Dutchtown and Grand-Gravois", range(7716, 7720), range(-14103, -14099)),
    "carondelet": ("Carondelet", range(7710, 7713), range(-14102, -14099)),
    "bevo": ("Bevo Mill", range(7715, 7718), range(-14106, -14103)),
    "chain-of-rocks": ("Chain of Rocks", range(7750, 7753), range(-14092, -14088)),
}
AREA = os.environ.get("OSTL_AREA", "downtown")
# "b_7711_-14117_6_6" is a plain block of cells: first row, first column, rows, columns. City blocks fill the space between areas.
_b = AREA.split("_")
AREA_NAME, _I, _J = AREAS[AREA] if AREA in AREAS else ("City block", range(int(_b[1]), int(_b[1]) + int(_b[3])), range(int(_b[2]), int(_b[2]) + int(_b[4])))
PILOT_CELLS = [(i, j) for i in _I for j in _J]
PILOT_BOX = (_I[0] * DY, _J[0] * DX, (_I[-1] + 1) * DY, (_J[-1] + 1) * DX)   # south, west, north, east


def rings_of(geom):
    return [((lon - LON0) * KX, (lat - LAT0) * KY) for lat, lon in geom]


def assemble(ways):
    """Join multipolygon member ways into closed rings. Same order as assemble() in viewer/geometry.js."""
    same = lambda a, b: abs(a[0] - b[0]) < 1e-6 and abs(a[1] - b[1]) < 1e-6   # degrees, about 0.1 m
    rings, left = [], [list(w) for w in ways]
    while left:
        ring, guard = left.pop(0), 0
        while not same(ring[0], ring[-1]) and guard < 500:
            guard += 1
            k = next((n for n, w in enumerate(left) if same(w[0], ring[-1]) or same(w[-1], ring[-1])), -1)
            if k < 0: break
            w = left.pop(k)
            ring += w[1:] if same(w[0], ring[-1]) else w[:-1][::-1]
        if same(ring[0], ring[-1]) and len(ring) >= 4: rings.append(ring)
    return rings
