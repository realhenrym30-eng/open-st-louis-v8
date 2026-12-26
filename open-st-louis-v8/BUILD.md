# Build and local development

## Requirements

- Python 3.13+ (standard library only)
- A modern browser with WebGL 2 (Chrome, Edge, Firefox, Safari)
- To build the pilot: `pip install -r scripts/requirements.txt`
- Optional: Node.js, only for `node --check` syntax checks

There is no build step. The viewer is plain ES modules; three.js is vendored in `viewer/vendor/`, so the open view works without a CDN.

## Run locally

From the repo root:

```
python3 -m http.server 8008
```

Open http://localhost:8008/viewer/. Use `localhost`, not a `file://` path: browsers block modules and caching on `file://`.

## Build the offline Downtown pilot

```
pip install -r scripts/requirements.txt
python scripts/test_lidar.py       # checks the measuring code on an invented point cloud
python scripts/pilot.py --check    # can the servers be reached?
python scripts/pilot.py            # footprints, lidar, aerial mosaic, verify
```

Needs overpass-api.de (or a mirror), usgs-lidar-public.s3.amazonaws.com and imagery.nationalmap.gov. Without the last one it falls back to basemap.nationalmap.gov, about three times coarser. Point cloud files stay in `data/raw/lidar/` (git-ignored); running again reuses them. Commit `data/` and `evidence/`.

To build another area, add it to `AREAS` in `scripts/geo.py` and run `OSTL_AREA=<id> python scripts/pilot.py`.

## Rebuild the whole city

`python scripts/city_ground.py`, `city_aerial.py`, `clean_found.py`, `city.py`, `rail.py` write `data/city/` and `data/city.json`. They need the raw lidar downloads in `data/raw/`, which are not in the zip.

## Make snapshot tiles (recommended before publishing)

```
python scripts/tiles.py --list                    # named areas
python scripts/tiles.py downtown cwe forest-park  # download them
python scripts/tiles.py --bbox 38.61 -90.21 38.64 -90.18
python scripts/tiles.py downtown --refresh        # update cells you already have
```

- Cells are 0.005° by 0.0064° (about 555 m square), indexed `<floor(lat/0.005)>_<floor(lon/0.0064)>`.
- The script waits 3 seconds between requests and moves to the next server when one fails. If some cells fail, run the same command again later; finished cells are skipped.
- Full server responses go to `data/raw/overpass/<date>/` (git-ignored, never edited). Trimmed copies go to `data/tiles/`, and `data/tiles/manifest.json` lists them.
- Commit `data/tiles/`. A downtown cell is roughly 0.1 to 0.4 MB.

## Trains (optional)

1. Download Metro's GTFS schedule zip from https://www.metrostlouis.org/developer-resources and read its terms.
2. Save it as `data/raw/gtfs.zip`.
3. `python scripts/transit.py data/raw/gtfs.zip` writes `data/derived/transit.json`.

Trains move along rail shapes at a fixed, made-up speed. Tunnels are drawn at street level.

## Checks before committing

```
python scripts/verify.py
for f in viewer/*.js; do node --check "$f"; done   # optional
```

`verify.py` checks evidence records, that snapshot tiles match the manifest and carry dates, and that the Overpass query in `viewer/data.js` matches `scripts/tiles.py`.

Then open the viewer and check: buildings load, Walk and Fly work, Dusk lights windows, Data check colours buildings, and clicking a building shows its sources.

## Deploy to GitHub Pages

```
git init && git add . && git commit -m "Open St. Louis"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/open-st-louis.git
git push -u origin main
```

On GitHub: Settings > Pages > Deploy from a branch > `main`, folder `/ (root)`. The root `index.html` forwards to `viewer/`.

Before sharing the link widely: make snapshot tiles for the areas people will visit (public Overpass servers are for light use), and note the base map tile terms in DATA_SOURCES.md.

## Photoreal view (optional, per visitor)

Each visitor pastes their own Google Maps Platform API key with the Map Tiles API and billing enabled. The key stays in their browser. Before featuring this on a public site, add the Google Maps logo next to the credits as Google's Map Tiles policies require.
