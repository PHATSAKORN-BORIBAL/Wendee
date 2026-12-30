#!/usr/bin/env python3
"""Puts everything into one HTML file that works without a network. usage: build.py OUT [--framed]
--framed leaves out the page's own security policy, for hosts that set one and add scripts."""
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The browser itself guarantees that nothing leaves the page: no address may be contacted.
POLICY = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; base-uri 'none'; form-action 'none'"


def main():
    page = (ROOT / "app/index.html").read_text()
    wasm = {n: base64.b64encode((ROOT / f"build/{n}.wasm").read_bytes()).decode() for n in ("solver", "checker", "bound")}
    parts = {"/*{{data}}*/": f'"use strict";\nconst DATA = {json.dumps({"wasm": wasm}, separators=(",", ":"))};', "<!--csp-->": "" if "--framed" in sys.argv else f'<meta http-equiv="Content-Security-Policy" content="{POLICY}">'}
    for name in ("style.css", "text.js", "samples.js", "model.js", "engine.js", "worker.js", "check.js", "explain.js", "xlsx.js", "app.js"):
        parts["/*{{" + name + "}}*/"] = (ROOT / "app" / name).read_text()
    for marker, content in parts.items():
        assert page.count(marker) == 1, marker
        assert ("</style" if "style" in marker else "</script") not in content.lower(), marker
        page = page.replace(marker, content)
    out = Path(sys.argv[1])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    print(f"{out}: {len(page.encode()) / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
