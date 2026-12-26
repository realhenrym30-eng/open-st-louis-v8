# Open St. Louis

An open 3D model of the St. Louis region that runs in a web browser. Every building links back to the OpenStreetMap record it came from, and the model says plainly when a height, roof or facade is a guess.

## Try it locally

You need Python 3 and a modern browser. No packages to install.

1. Unzip, and open a terminal **in this folder** (the one with this README).
2. Run `python3 -m http.server 8008` (on Windows: `py -m http.server 8008`). Leave that window open.
3. Open http://localhost:8008/viewer/

If you still see an older version, stop the old server window first (Ctrl+C) and reload with Ctrl+Shift+R (Mac: Cmd+Shift+R). The panel should say "Version 8."

## What you see

- **Buildings** from OpenStreetMap, with real roof shapes where they're mapped (gabled, hipped, pyramidal, dome, onion, skillion, mansard), building parts, setbacks and courtyards.
- **One continuous city**, 681 map cells, with nothing loaded from outside this folder: measured heights and roofs from USGS lidar (flown February 2017), aerial imagery, and real hills you can switch to flat.
- **Weather, time of day and lighting**: clear, rain, storm, snow and more; sunset and night; a heavier "RTX look" (screen-space, not real ray tracing).
- **Traffic, buses, MetroLink trains and the Loop Trolley**. Tracks and stations are mapped. The vehicles, their timing and the weather are made up. Press Drive to take a car.
- **Facades** drawn as real materials with relief and reflective glass, with windows lined up to each building's floors. The patterns are illustrative: they use OpenStreetMap's `building:material` when it exists and are guessed from type and location when it doesn't.
- **Roads, sidewalks and trees**, plus aerial imagery from USGS / USDA NAIP (public domain) or a plain map underneath.
- **Hand-built landmarks**: the Arch, Old Courthouse, Eads Bridge, Union Station, Busch Stadium, Cathedral Basilica, City Museum, the water towers, the Delmar Loop, the Zoo, Forest Park, Tower Grove Park and more. Click one to see what was measured and what was drawn by hand.
- **Buildings missing from OpenStreetMap** in Clayton, Ladue and elsewhere, found in USGS lidar.
- **Data check**: colours every building by how its height is known (measured, from floor count, or guessed). Click any building to see its sources and a link to fix it on OpenStreetMap.
- **Photoreal** (optional): Google's 3D city mesh with real shapes and textures, using your own Google Maps Platform key. It is not open data and nothing from it is stored in this project.

## Where the data comes from

The viewer loads, in order: snapshot files committed in `data/tiles/`, then this browser's cache, then live OpenStreetMap data from public Overpass servers (switching servers when one is busy). Run `python scripts/tiles.py downtown` to make snapshots so the site doesn't depend on those servers. See DATA_SOURCES.md.

## Contributing

Start small: add a missing height, roof shape or material to one building on OpenStreetMap, or send a photo. See CONTRIBUTING.md. AI agents: read AGENTS.md first.

## Licenses

Code: MIT (LICENSE). OpenStreetMap data: ODbL, © OpenStreetMap contributors. three.js (MIT) is included in `viewer/vendor/`. The optional photoreal view loads 3DTilesRendererJS (Apache 2.0) from a CDN.
