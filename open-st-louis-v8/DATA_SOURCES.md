# Data sources

Status as of 2026-12-25. "In use" means the viewer reads it today.

| Source | What it gives | License / terms | Status |
|---|---|---|---|
| OpenStreetMap via Overpass API (overpass-api.de, maps.mail.ru, overpass.private.coffee, overpass.osm.jp) | Buildings, building parts, roof shapes and heights where mapped, roads, trees, woods | ODbL, © OpenStreetMap contributors | In use: snapshots for the pilot, live elsewhere |
| USGS The National Map, USGSImageryOnly tile service | Aerial ground imagery (mostly USDA NAIP, about 1 m pixels) | Public domain (US government) | In use, default ground |
| CARTO light_nolabels base map | Plain map ground, and fallback when aerial tiles fail | Free for limited non-commercial use with credit; check CARTO's terms before heavy use | In use |
| Google Photorealistic 3D Tiles (Map Tiles API) | Real 3D mesh of the city | Proprietary; visitor's own key; no storage or redistribution; attribution and logo required | Optional view only |
| Metro St. Louis GTFS (https://www.metrostlouis.org/developer-resources) | Rail routes for simulated trains | Metro's developer terms | Script ready, data not included |
| Building outlines found in lidar (`data/derived/footprints/`) | Buildings OpenStreetMap doesn't have yet | Derived from public domain USGS lidar | In use outside Downtown |
| Microsoft US Building Footprints, Overture Maps | Outlines for nearly every US building | ODbL | Not used yet; the next step for the rest of the metro |
| Published building heights (`data/overrides.json`) | Buildings newer than the lidar | One evidence record each | In use for One Cardinal Way |
| Gateway Arch design equation | Arch shape | See evidence/gateway-arch-shape.json | In use, source needs checking |
| City of St. Louis open data (https://www.stlouis-mo.gov/data/) | Parcels, zoning, building permits, street trees | Check each dataset | Planned, not yet checked |
| USGS 3DEP lidar, public point clouds (usgs-lidar-public.s3.amazonaws.com) | Measured heights and roof shapes for the Downtown pilot | Public domain (US government) | In use for the pilot: USGS_LPC_MO_StLouis_2017_LAS_2018, flown 2017-02-17 to 2017-02-27 (`data/derived/lidar/manifest.json`) |
| USGS NAIPImagery image service (imagery.nationalmap.gov) | Aerial mosaic baked for the pilot, about 0.6 m pixels | Public domain (US government) | In use for the pilot, photos from 2019 to 2022 (`data/imagery/<area>.json`) |
| Historic maps and aerials (Sanborn, Whipple, Compton & Dry 1875) | Then and now views | Varies; need a dated, reusable scan | Planned |
| USGS 3DEP lidar ground points | Hills (`data/city/ground.bin.gz`), raised road decks, trees | Public domain (US government) | In use city-wide |
| OpenStreetMap railways and stations | MetroLink and Loop Trolley tracks (`data/city/rail.json`) | ODbL, © OpenStreetMap contributors | In use |
| OpenStreetMap shops and amenities | Delmar Loop business names and places (`viewer/landmarks/loop-data.js`) | ODbL, © OpenStreetMap contributors | In use |
| Wikimedia Commons photos of the Loop | Looked at for shapes and colours; no pixels used | Openly licensed; listed in `evidence/landmark-delmar-loop.json` | Reference only |
| OpenStreetMap zoo survey (`scripts/zoo.py`) | Every zoo wall, fence, pool, yard, building, gate, lamp; car park aisles | ODbL, © OpenStreetMap contributors | In use |
| USGS NAIP aerial of the zoo | Roof colours only | Public domain | In use |

## Rules

- Every snapshot tile records its OpenStreetMap timestamp, download date and server.
- Raw downloads are never edited. Derived files say how they were made.
- Anything guessed is labelled as guessed in the viewer (see Data check).
- New sources go in this table with license and status before any code uses them.
