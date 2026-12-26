# Contributing

One good block beats a mediocre city. Pick something small.

## No coding needed

- **Fix a building.** Turn on Data check, click a red (guessed) building, choose "Fix or add details", and add `height`, `building:levels`, `roof:shape` or `building:material` on OpenStreetMap. It appears here after the next snapshot refresh.
- **Share a photo.** Open a "Share a photo" issue. Only photos you took. Blur faces and license plates, and remove location data first (`python scripts/strip_photo.py in.jpg out.jpg` removes metadata but does not blur).
- **Report a mistake.** Open a "Correction" issue with a source link.

## Code or data

1. Read AGENTS.md (it is the map of the code for humans too).
2. Keep pull requests to one change.
3. Run `python scripts/verify.py` and check the viewer locally.
4. Facts that don't come from OpenStreetMap need an evidence record (evidence/README.md).

Discord: invite link to be added.
