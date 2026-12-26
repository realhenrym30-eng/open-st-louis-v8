// Where map data comes from, in order:
//   1. Snapshot files in data/tiles/ (made by scripts/tiles.py, committed to the repo)
//   2. This browser's cache of earlier downloads (14 days)
//   3. Live OpenStreetMap data from public Overpass servers, trying the next server
//      when one is busy and pausing servers that keep failing.
// The query must stay identical to QUERY in scripts/tiles.py.
export const DY = 0.005, DX = 0.0064, QUERY_VERSION = 1;
export const cellOf = (lat, lon) => [Math.floor(lat / DY), Math.floor(lon / DX)];
export const cellBox = (i, j) => [i * DY, j * DX, (i + 1) * DY, (j + 1) * DX];   // south, west, north, east

export function query([s, w, n, e]) {
  const b = [s, w, n, e].map(v => v.toFixed(5)).join(',');
  return `[out:json][timeout:90];(way["building"](${b});way["building:part"](${b});` +
    `relation["building"]["type"="multipolygon"](${b});relation["building:part"]["type"="multipolygon"](${b});` +
    `node["natural"="tree"](${b});way["natural"="wood"](${b});way["landuse"="forest"](${b});way["highway"](${b}););out geom qt;`;
}

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.jp/api/interpreter',
];
const CACHE = 'open-stl-cells-v' + QUERY_VERSION, MAX_AGE = 14 * 864e5;

export class CellSource {
  constructor(base = '../data/tiles/') {
    this.base = base;
    this.snapshots = new Set();
    this.servers = MIRRORS.map(url => ({ url, pausedUntil: 0, fails: 0 }));
    this.ready = fetch(base + 'manifest.json').then(r => r.ok ? r.json() : { cells: [] })
      .then(m => { this.snapshots = new Set(m.cells || []); }).catch(() => {});
  }

  async load(i, j) {
    await this.ready;
    const key = `${i}_${j}`;
    if (this.snapshots.has(key)) {
      try { const r = await fetch(`${this.base}${key}.json`); if (r.ok) return { ...(await r.json()), from: 'snapshot' }; } catch {}
    }
    const cached = await this.fromCache(key);
    if (cached) return { ...cached, from: 'cache' };

    const body = new URLSearchParams({ data: query(cellBox(i, j)) });
    const now = Date.now();
    const order = [...this.servers].sort((a, b) => Math.max(a.pausedUntil, now) - Math.max(b.pausedUntil, now) || a.fails - b.fails);
    let lastError = 'all map data servers are paused after errors';
    for (const s of order) {
      if (s.pausedUntil > Date.now()) continue;   // never hammer a server that just failed
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
      try {
        const r = await fetch(s.url, { method: 'POST', body, signal: ctl.signal });
        if (!r.ok) throw new Error(`${r.status}`);
        const j = await r.json();
        if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error('server overloaded');
        s.fails = 0; s.pausedUntil = 0;
        const out = { snapshot: j.osm3s?.timestamp_osm_base, server: s.url, elements: j.elements || [] };
        this.toCache(key, out);
        return { ...out, from: 'live' };
      } catch (err) {
        s.fails++; s.pausedUntil = Date.now() + Math.min(180000, 15000 * 2 ** (s.fails - 1));
        lastError = `${new URL(s.url).host}: ${err.name === 'AbortError' ? 'timed out' : err.message}`;
      } finally { clearTimeout(timer); }
    }
    throw new Error(lastError);
  }

  serversAvailable() { return this.servers.filter(s => s.pausedUntil < Date.now()).length; }

  async fromCache(key) {
    if (!self.caches) return null;
    try {
      const c = await caches.open(CACHE), r = await c.match(`https://cache.open-stl.invalid/${key}`);
      if (!r) return null;
      const j = await r.json();
      return Date.now() - j.savedAt < MAX_AGE ? j : null;
    } catch { return null; }
  }
  async toCache(key, data) {
    if (!self.caches) return;
    try { const c = await caches.open(CACHE); await c.put(`https://cache.open-stl.invalid/${key}`, new Response(JSON.stringify({ ...data, savedAt: Date.now() }))); } catch {}
  }
}
