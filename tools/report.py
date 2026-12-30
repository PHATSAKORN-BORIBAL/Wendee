#!/usr/bin/env python3
"""Fills the tables between <!-- begin:x --> and <!-- end:x --> from results/. --check only compares."""
import json
import re
import statistics as st
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def table(head, rows):
    return "\n".join(["| " + " | ".join(head) + " |", "|" + "---|" * len(head)] + ["| " + " | ".join(map(str, r)) + " |" for r in rows])


def tables():
    m, c = json.loads((ROOT / "results/measured.json").read_text()), json.loads((ROOT / "results/compare.json").read_text())
    by = lambda rows, *keys: {k: [r for r in rows if tuple(r[q] for q in keys) == k] for k in dict.fromkeys(tuple(r[q] for q in keys) for r in rows)}
    secs = lambda v: f"{v:.2f}" if v < 0.995 else f"{v:.1f}"
    middle = lambda v: secs(st.median(v))
    plan, never, repair = by(m["plan"], "size"), by(m["never"], "size", "tight"), by(m["repair"], "size", "days")
    span = lambda v: f"{min(v)}" if min(v) == max(v) else f"{min(v)} – {max(v)}"
    no = lambda rows: [r for r in rows if r["state"] == "impossible"]
    done = lambda rows: [r for r in rows if r["state"] == "done"]
    score = lambda rows, t: round(st.median([r["after"].get(str(t), r["cost"]) for r in done(rows)]))
    planned = lambda th: [[k[0], f"{len(done(r))} {'จาก' if th else 'of'} {len(r)}", f"{middle([q['first'] for q in done(r)])} / {secs(max(q['first'] for q in done(r)))}", *([] if th else [score(r, 3), score(r, 10), score(r, 20)]), " / ".join(str(max(q[w] for q in done(r))) for w in ("all", "night", "free")), sum(q["wrong"] for q in done(r))] for k, r in plan.items()]
    repaired = lambda th: [[k[0], k[1], f"{round(st.median([q['others'] for q in r]))} / {max(q['others'] for q in r)}", f"{sum(q['checked'] for q in r)} {'จาก' if th else 'of'} {len(r)}", f"{middle([q['seconds'] for q in r])} / {secs(max(q['seconds'] for q in r))}", *([] if th else [sum(q["wrong"] for q in r)])] for k, r in repair.items()]
    hopeless = lambda th: [[k[0], f"{r[0]['shifts']} / {k[0] * 22}", f"{sum(q['state'] == 'impossible' and q['checked'] for q in r)} {'จาก' if th else 'of'} {len(r)}", f"{middle([q['seconds'] for q in no(r)])} / {secs(max(q['seconds'] for q in no(r)))}", *([] if th else [span([q['steps'] for q in no(r)])]), span([q['more'] for q in no(r) if 'more' in q]), f"{sum(bool(q.get('moreChecked')) for q in no(r))} {'จาก' if th else 'of'} {len(no(r))}"] for k, r in never.items()]
    o, h = f"app, {c['own seconds']} s", f"HiGHS, {c['highs seconds']} s"
    return {
        "plan": table(["People", "Planned", "Seconds to the first valid roster, middle / worst", "Score after 3 s", "10 s", "20 s", "Largest difference: all / nights / weekends", "Broken rules"], planned(False)),
        "plan-th": table(["คน", "จัดได้", "วินาทีจนได้ตารางแรกที่ผ่านทุกกฎ กลาง / ช้าสุด", "ต่างกันมากสุด: เวรรวม / ดึก / วันหยุด", "กฎที่ผิด"], planned(True)),
        "never": table(["People", "Shifts asked for / all limits together", "Impossible, proof accepted by the checker", "Seconds, middle / worst", "Steps of the proof", "More people needed", "Number proven smallest"], hopeless(False)),
        "never-th": table(["คน", "เวรที่ต้องการ / ทุกคนขึ้นรวมกันได้", "พิสูจน์ได้ว่าจัดไม่ได้ และตัวตรวจยอมรับ", "วินาที กลาง / ช้าสุด", "ต้องเพิ่มกี่คน", "พิสูจน์ว่าน้อยสุดแล้ว"], hopeless(True)),
        "repair": table(["People", "Days away", "Changes for others, middle / most", "Proven smallest, accepted by the checker", "Seconds, middle / worst", "Broken rules"], repaired(False)),
        "repair-th": table(["คน", "ลากี่วัน", "คนอื่นเปลี่ยนกี่ช่อง กลาง / มากสุด", "พิสูจน์ว่าน้อยสุดแล้ว", "วินาที กลาง / ช้าสุด"], repaired(True)),
        "compare": table(["People", "Team", f"Score: {o}", f"Score: {h}", f"No roster is below: {o}", h], [[r["size"], r["seed"], r["own"]["cost"], "nothing found" if r["highs"]["cost"] is None else f"{r['highs']['cost']:,}" + (" (proven best)" if r["highs"]["proven"] else ""), r["own"]["low"], r["highs"]["low"]] for r in c["rows"]]),
        "smallest": table(["Work of a ward of", "People needed at least", "Proof accepted", "Seconds"], [[r["size"], r["n"], "yes" if r["checked"] else "no", secs(r["seconds"])] for r in m["smallest"]]),
        "machine": m["machine"],
    }


def main():
    made, stale = tables(), []
    for path in [*ROOT.glob("*.md"), *(ROOT / "docs").glob("*.md")]:
        text = path.read_text()
        new = re.sub(r"<!-- begin:([\w-]+) -->\n.*?<!-- end:\1 -->", lambda m: f"<!-- begin:{m[1]} -->\n{made[m[1]]}\n<!-- end:{m[1]} -->", text, flags=re.S)
        if new != text:
            stale.append(path.name)
            if "--check" not in sys.argv:
                path.write_text(new)
    if "--check" in sys.argv:
        assert not stale, f"tables do not match results/: {stale}"
        print("tables match results/")
    else:
        print("updated:", stale or "nothing")


if __name__ == "__main__":
    main()
