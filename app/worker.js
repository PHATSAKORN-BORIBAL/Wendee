"use strict";
// Answers the page's questions, normally inside a worker so that the page stays usable.

function serve(modules, post) {
  let E = null;
  return (m) => {
    const say = (x) => post({ id: m.id, ...x });
    try {
      E ||= makeEngine(modules, { build, addRules, needOn, usualMax });
      if (m.task === "make") {
        let last = 0;
        const r = E.make(m.P, m.ms, (step) => { if (performance.now() - last > 150) { last = performance.now(); say({ step }); } }, Math.random, m.like);
        if (r.why && r.why.proof) delete r.why.proof.proof;
        if (r.paid) r.paid = r.paid.map(({ v, ...k }) => k);
        say({ done: r });
      } else if (m.task === "ways") {
        const out = (kind) => { const w = E.wayOut(m.P, kind, m.ms); if (w.paid) w.paid = w.paid.map(({ v, ...k }) => k); say({ way: w }); };
        out(m.kinds[0]);                               // the quick ones first
        E.loosen(m.P, m.ms / 2, (way) => say({ way }));
        m.kinds.slice(1).forEach(out);
        say({ done: true });
      } else if (m.task === "repair") {
        const r = E.repair(m.P, m.old, m.from, m.ms);
        if (r.paid) r.paid = r.paid.map(({ v, ...k }) => k);
        delete r.gaps; say({ done: r });
      } else if (m.task === "smallest") say({ done: E.smallest(m.P, m.ms) });
    } catch (e) { E = null; say({ error: String(e && e.message || e) }); }
  };
}
