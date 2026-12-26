# Guide for AI agents (and new contributors)

Read README.md, BUILD.md and DATA_SOURCES.md first. Then this file.

## Ground rules

- Never invent facts, sources, URLs or dates. If you can't check something, mark it `needs checking`.
- Keep measured, estimated and illustrative apart. Anything guessed must say so in the viewer (the info card and Data check view).
- Never edit files in `data/raw/`. Write derived data elsewhere and record how it was made.
- Don't store anything from the Google photoreal view. It is a visitor-side layer only.
- Photos: no faces, no license plates, no location metadata.
- One change per pull request. Run `python scripts/verify.py` before committing.

## Map of the code

```
viewer/
  index.html     Page, styles, import map, control panel, key dialog
  main.js        Scene, camera and controls, sky and lighting, ground imagery,
                 cell loading and unloading, picking, walk mode, toggles, main loop
  geometry.js    OSM elements -> meshes: building rules (heights, roofs, facades),
                 roof builders, roads and sidewalks, trees
  textures.js    Procedural facade, roof and road textures; material shader patches
                 (wall tint mask, glossy glass, lit windows at dusk, Data check colours)
  data.js        Cell grid, Overpass query, snapshot -> cache -> live server fallback
  surfaces.js    Generated brick, stone, metal and glass with relief; shared by facades and landmarks
  landmarks/     Hand-built models: kit.js (tools), downtown.js, around.js, ladue.js, city.js, loop.js, zoo.js, parks.js; index.js and list-city.js hold positions and sources
  photoreal.js   Optional Google 3D Tiles layer (loaded on demand from a CDN)
  vendor/        three.js r170 core, MapControls/OrbitControls, Sky (MIT)
scripts/
  geo.py         Shared constants: origin, metres per degree, cell size, pilot cells
  pilot.py       Builds the offline Downtown pilot (runs the next three, then verify)
  lidar.py       USGS 3DEP point cloud -> heights and roof shapes per footprint
  landmarks.py   Fits small round landmarks (Old Courthouse dome) from raw lidar points
  imagery.py     Bakes the pilot's aerial mosaic
  places.py      Matches the landmark wish list to mapped buildings by name
  landmark_records.mjs  Starts an evidence record for each new landmark, marked "needs checking"
  test_lidar.py  End-to-end test of lidar.py on an invented point cloud (temp folder only)
  tiles.py       Download snapshot tiles from Overpass (polite, resumable)
  transit.py     GTFS zip -> data/derived/transit.json
  verify.py      Pre-commit checks
  strip_photo.py Remove JPEG metadata
data/tiles/      Snapshot tiles + manifest.json (committed)
data/overrides.json  Hand-entered shapes for buildings newer than the lidar, each with an evidence record
data/pilot.json  Present = viewer runs the offline pilot (made by pilot.py)
data/imagery/    Baked aerial mosaic + its source record
data/raw/        Untouched downloads (overpass/ is git-ignored)
data/derived/    Derived files: lidar/<cell>.json + manifest.json, transit.json
evidence/        One JSON record per non-OSM fact
```

## Coordinates

- Origin 38.627 N, 90.191 W (downtown). Local metres: x east, y north.
- Scene: x east, y up, **z = -north**. Helpers: `toX(lon)`, `toY(lat)` in geometry.js; `xy()` in geo.py.
- Constants must match in `viewer/geometry.js`, `viewer/data.js` and `scripts/geo.py`.
- Cells: `i = floor(lat / 0.005)`, `j = floor(lon / 0.0064)`, key `"i_j"`.

## How a cell becomes meshes

1. `CellSource.load(i, j)` returns Overpass-style `{snapshot, elements}`. Snapshot tiles store geometry as `[lat, lon]` arrays; live data uses `{lat, lon}`; `parse()` accepts both.
2. `parse()` keeps buildings whose first corner is inside this cell (so neighbours don't duplicate them), clips roads to the cell, collects tree nodes and wood polygons.
3. `buildCell()`:
   - Outlines with `building:part` pieces inside are skipped; parts inherit the outline's name, type and materials.
   - `describe()` decides height, roof shape, floor count, facade style and colours, and records where each came from (`heightSrc`, `shapeSrc`, `styleSrc`, `quality` 0 measured / 1 from floors / 2 guessed).
   - Walls get UVs of one bay by one floor so windows line up with floors. Gabled/hipped roofs on 4-corner footprints get real ridges; other shapes use profile rings shrunk toward the centroid.
   - Everything is merged into one geometry per material, with a `bid` attribute pointing into `meta` for picking and a `quality` attribute for Data check.
4. `main.js` turns geometries into meshes (shadows on), trees into one InstancedMesh per cell.

Loading: up to 2 cells at a time, nearest first, 5x5 cells around the view; cells beyond 7x7 are disposed. Failed cells back off; servers that fail are paused (15 s, doubling to 3 min) and never retried while paused.

## The offline city (version 8)

- `data/city.json` turns it on and lists the cells. `city.js` draws the whole city coarsely (`data/city/far*`, `ground.bin.gz`) and `main.js` swaps in up to 30 detailed cells (14 on phones) near the view. It replaces the old one-area-at-a-time pilot; `data/pilot.json` is only used by the build scripts.
- Build order after new data: `tiles.py`, `lidar.py`/`pilot.py`, `city_ground.py`, `city_aerial.py`, `clean_found.py`, `city.py`, `rail.py`, then `pilot.outlines()` whenever a landmark's `keys` change.
- `terrain.js` holds real ground heights (3DEP, about 6.6 m grid, 5 cm steps). Everything is built flat, then lifted. Landmarks with `ground: true` follow the hill piece by piece; put separate objects inside `k.at(u, v, fn)`.
- `post.js` sky, haze, reflections and the RTX look; `surfaces.js` materials (each patched material needs its own `customProgramCacheKey`); `weather.js`, `traffic.js`, `transit.js` are invented movement on mapped roads and tracks.
- `clean_found.py` removes lidar-found shapes that stand on water or have a road running through them; reasons are in `data/derived/footprints-removed.json`.

## Lidar roofs

- `buildCell(parsed, box, lidar)` looks each building up by key: `w<way id>` or `r<relation id>.<ring number>`. `assemble()` exists in geometry.js and geo.py and must return rings in the same order.
- Lidar beats every OSM height and roof tag, and replaces `building:part` pieces inside a measured outline. Record types: `levels` (stacked flat slabs), `surface` (the lidar surface, trimmed to the footprint), `absent` (OSM values stay, and the info card says why).
- `lidar.py` settles feet or metres by checking the Gateway Arch's height and stops if it can't. It also slides the cloud up to 4 m onto the footprints and records the shift.
- Hand-tune a landmark only after looking at it with lidar on. `data/derived/lidar/manifest.json` lists named buildings and disagreements with OSM heights.

## Offline areas

`geo.AREAS` lists them; `OSTL_AREA=<id> python scripts/pilot.py` builds one, `python scripts/pilot.py --assemble` lists every complete one in `data/pilot.json`. The viewer shows one area at a time.

**Buildings OpenStreetMap doesn't have** are found by `find_buildings()` in lidar.py (every area except Downtown) and stored in `data/derived/footprints/` with `found: lidar`, IDs from 9 000 000 000. Their outlines are approximate and the info card says so. If someone maps the building later, refresh the tiles and rerun lidar.py: mapped outlines win.

## Hand-built landmarks

- Write `(ctx) => Kit` in the building's own frame (u along the main wall, v to its left, y up, metres), then list it in `landmarks/index.js`, `list-city.js` or `parks.js` with its position, angle and the OSM keys it replaces.
- `known` says what the model was sized from, `drawn` says what was made up. Keep both honest: they are shown to visitors.
- Run `node scripts/landmark_records.mjs` for a starting evidence record. Set `checked` and a date only after comparing the claim with its source yourself.
- Ladue High's wall materials and Bissell, Compton Hill and Chain of Rocks details have not been compared with photos.

## Look

Real materials at real sizes, kept calm: `FACADE` in textures.js draws one bay by one floor with colour, relief and shine; the shader gives each window its own blind and tint and adds weathering at building scale. `PAPER` in geometry.js softens colours; `ao` darkens wall bases; `contact` shades the ground; `drapeAt()` tones all aerial pixels. No photos of real walls are used. Baked imagery itself is never recoloured.

## Adding a facade style

Add a draw function to `FACADE` (colour, height, shine, mask canvases; one bay by one floor), an entry in `STYLES` with a bay width and palette, and rules in `describe()`. Keep the mask: wall 255, trim about 150, glass 0.

## Adding a roof shape

Add a profile to `PROFILES` (list of `[scale, height]` from eave to top) or a special builder like `pitched()`, then allow the name in `describe()`. Test with the fixture approach below.

## Testing without network

Make a fake tile: write an Overpass-style JSON for one cell into `data/tiles/<i>_<j>.json`, list it in `manifest.json`, serve the repo, and open the viewer. `window.openStl.look(tx, tz, x, y, z)` and `window.openStl.walkTo(x, z, headingDegrees)` move the camera for screenshots. Headless Chrome works with `--use-angle=swiftshader --enable-unsafe-swiftshader`.

## Known limits

- The pilot's lidar is from February 2017. A building that replaced an older one since then shows the OLD building's shape unless OpenStreetMap has a `start_date`; compare with the 2022 aerial.
- The aerial has its own shadows baked in, and tall buildings lean slightly in it.
- Lidar sees roofs from above only: overhangs and arcades become solid walls down to the street.
- A building split across a cell boundary is drawn once, in the cell of its first corner; parts and their outline in different cells can overlap.
- Gabled and hipped roofs are exact only on 4-corner footprints; others are approximated and shapes like gambrel, round and sawtooth are simplified.
- Buildings with courtyards always get flat roofs.
- Raised roads follow lidar deck heights; tunnels are left out.
- Meshing runs on the main thread (a short hitch per cell). Next step: a web worker.

## Next tasks

See ROADMAP.md. Good first agent tasks: web-worker meshing; parapets on flat roofs; proper straight-skeleton roofs for any footprint; trees from lidar.
