"""Find the places on the landmark wish list among the mapped buildings, so the viewer can jump to them.

  python scripts/places.py    # reads data/tiles, writes data/derived/places.json
Matching is by OpenStreetMap name only; anything without a match is reported, not guessed.
"""
import json, pathlib, re
from geo import KX, KY, LAT0, LON0, AREAS

ROOT = pathlib.Path(__file__).resolve().parent.parent
WANT = """Anheuser-Busch Brewery=anheuser.?busch.*brew|^brew ?house|budweiser
Fox Theatre=fox theat|Saint Louis Art Museum=^saint louis art museum|^st. louis art museum|Old Cathedral=basilica of saint louis, king|City Hall=city hall|Old Post Office=^old post office|Central Library=central public library
Railway Exchange Building=railway exchange|Union Trust Building=union trust|Chemical Building=chemical building|Security Building=security building|Merchants Laclede Building=laclede building|Mississippi Valley Trust=mississippi valley|Arcade Building=arcade apart|Southwestern Bell Building=southwestern bell
Eagleton Courthouse=eagleton|Soldiers Memorial=soldiers|Stifel Theatre=stifel|Campbell House=campbell house|Christ Church Cathedral=christ church cathedral|Eugene Field House=field house|Missouri Athletic Club=^missouri athletic club$|Merchandise Mart=merchandise mart|Lammert Building=lammert|Cupples Station=cupples station loft|Raeder Place=raeder|American Theatre=american theat|orpheum
General American Life=general american|Shell Building=shell building|Hotel Statler=statler|marriott st. louis grand|Powell Hall=powell|The Sheldon=sheldon|Masonic Temple=masonic|new masonic|Scottish Rite Cathedral=scottish rite|Samuel Cupples House=cupples house|College Church=college church|Continental Life Building=continental life|continental building|Pulitzer Arts Foundation=pulitzer|Contemporary Art Museum=contemporary art
Rock Church=alphonsus|City Foundry=foundry|The Armory=^armory|Washington Tabernacle=washington tab|Chase Park Plaza=chase park|Second Presbyterian Church=second presby|Tuscan Temple=tuscan|First Church of Christ, Scientist=first church of christ|Missouri History Museum=history museum|World's Fair Pavilion=world.?s fair pav|The Muny=muny|Flight Cage=flight cage|cypress swamp|Pilgrim Congregational Church=pilgrim cong|Union Avenue Christian Church=union avenue|Soldan High School=soldan
Linnean House=linnean|Tower Grove House=tower grove house|Soulard Market=soulard.*market|Chatillon-DeMenil Mansion=demenil|Lemp Mansion=lemp mansion|Lemp Brewery=lemp brew|St. Francis de Sales Oratory=francis de sales|SS. Peter and Paul Church=peter and paul|peter & paul|St. John Nepomuk Church=nepomuk|St. Vincent de Paul Church=vincent de paul|St. Mary of Victories Church=mary of victor|Resurrection of Our Lord Church=resurrection of our|Old City Hospital=city hospital|georgian|Magic Chef Mansion=magic chef|stockstrom|Sisters of St. Joseph Motherhouse=joseph.*motherhouse|joseph.*caronde|South Side National Bank=south side bank|south side national|Former City Asylum=metropolitan.*psych|asylum
Bissell Mansion=bissell mansion|Homer G. Phillips Hospital=homer g|Sumner High School=sumner high|Shelley House=shelley|Scott Joplin House=joplin|Most Holy Trinity Church=most holy trinity|St. Stanislaus Kostka Church=stanislaus|Shrine of St. Joseph=shrine of st.? joseph|shrine of saint joseph|Neighborhood Gardens Apartments=neighborhood gardens
Brookings Hall, WashU=^brookings hall|Graham Chapel, WashU=graham chapel|Olin Library, WashU=^olin library|Danforth University Center, WashU=danforth university center"""


def main():
    want = []
    for part in re.split(r"[|\n]", WANT):          # "Name=pattern|more pattern|Next=..."
        if "=" in part: n, p = part.split("=", 1); want.append([n, [p]])
        else: want[-1][1].append(part)
    where = {f"{i}_{j}": k for k, (_, I, J) in AREAS.items() for i in I for j in J}; seen, best = set(), {}
    for p in sorted((ROOT / "data/tiles").glob("*_*.json")):
        if p.stem not in where: continue
        for e in json.loads(p.read_text())["elements"]:
            t = e.get("tags") or {}; name = t.get("name", "")
            if e["id"] in seen or not name or re.search("parking|garage", name, re.I) or not (t.get("building") or t.get("building:part")): continue
            g = e.get("geometry") or [q for m in e.get("members", []) for q in m.get("geometry") or []]
            if not g: continue
            seen.add(e["id"]); la, lo = [q[0] for q in g], [q[1] for q in g]; c = ((min(la) + max(la)) / 2, (min(lo) + max(lo)) / 2); size = max((max(la) - min(la)) * KY, (max(lo) - min(lo)) * KX)
            for n, pats in want:
                if any(re.search(x, name, re.I) for x in pats) and (n not in best or size > best[n]["size"]): best[n] = {"name": n, "osm": name, "lat": round(c[0], 6), "lon": round(c[1], 6), "size": round(size)}
    out = [best[n] for n, _ in want if n in best]
    (ROOT / "data/derived/places.json").write_text(json.dumps(out, indent=0)); print(len(out), "found:", "; ".join(f"{o['name']} -> {o['osm']}" if o["name"].lower() not in o["osm"].lower() else o["name"] for o in out)); print("no match:", "; ".join(n for n, _ in want if n not in best))


if __name__ == "__main__":
    main()
