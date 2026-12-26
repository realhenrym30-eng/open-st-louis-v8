# Evidence

One JSON file per fact the model relies on that doesn't come straight from OpenStreetMap.

```json
{
  "claim": "What the model shows, in one sentence",
  "url": "Where you checked it (a public page, scan or dataset)",
  "locator": "Page, section, sheet or record number inside that source",
  "credit": "Who made the source",
  "date_checked": "YYYY-MM-DD, or null if nobody has checked it yet",
  "used_in": "File that uses it",
  "status": "checked | needs checking | disputed"
}
```

`python scripts/verify.py` fails if a record is missing a claim, url, locator or credit, and warns while `date_checked` is empty.

Lidar heights and roof shapes for the pilot live in `data/derived/lidar/`, covered by one record here (`lidar-3dep.json`, written by the script). Other building heights, roof shapes and materials belong in OpenStreetMap, not here: fix them there and they flow into the model on the next tile refresh.
