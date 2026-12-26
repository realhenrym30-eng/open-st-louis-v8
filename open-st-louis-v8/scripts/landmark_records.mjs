// Writes a starting evidence record for each hand-built landmark that has none. Every record starts as
// "needs checking" with no date: only change that after comparing the claim with the source yourself.
import fs from 'fs';
const dir = 'viewer/landmarks/', zero = new Proxy({}, { get: () => 0 });
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) for (const line of fs.readFileSync(dir + f, 'utf8').split('\n')) {
  const id = line.match(/^\s*\{ id: '([^']+)'/)?.[1]; if (!id) continue;
  const text = k => { const m = line.match(new RegExp(`\\b${k}: ((?:[^,']|'(?:[^'\\\\]|\\\\.)*')+)`)); return m ? m[1].trim().replace(/\s*\}\s*$/, '') : "''"; };
  const names = [...new Set([...fs.readFileSync(dir + f, 'utf8').matchAll(/^const (.*);$/gm)].map(m => m[1]).filter(t => /https:|lidar/i.test(t) && !/=>/.test(t)))].map(t => `const ${t};`).join('');
  const val = k => { try { return new Function(names + 'return ' + text(k))(); } catch { return null; } };
  const p = `evidence/landmark-${id}.json`; if (fs.existsSync(p)) continue;
  const [known, drawn, src] = ['known', 'drawn', 'src'].map(val); if (!known || !src) { console.log('look at', id, f); continue; }
  fs.writeFileSync(p, JSON.stringify({ claim: known, url: src, locator: 'needs checking: find the exact passage for each size and date in the claim', credit: new URL(src).host.replace('www.', ''), drawn_by_hand: drawn, date_checked: null, used_in: dir + f, status: 'needs checking' }, null, 2) + '\n');
}
