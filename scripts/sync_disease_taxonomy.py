#!/usr/bin/env python3
"""Generate js/disease-taxonomy.generated.js from data/disease_taxonomy_2026.json (SSoT)."""
from __future__ import annotations

import json
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_JSON = ROOT_DIR / "data" / "disease_taxonomy_2026.json"
OUT_JS = ROOT_DIR / "js" / "disease-taxonomy.generated.js"


def sync() -> Path:
    data = json.loads(SRC_JSON.read_text(encoding="utf-8"))
    body = json.dumps(data, ensure_ascii=False, indent=4)
    content = (
        "// AUTO-GENERATED FROM data/disease_taxonomy_2026.json — DO NOT EDIT DIRECTLY.\n"
        "// Run: python3 scripts/sync_disease_taxonomy.py\n"
        "(function (root) {\n"
        "    'use strict';\n"
        f"    const taxonomy = {body};\n"
        "    if (typeof module !== 'undefined' && module.exports) {\n"
        "        module.exports = taxonomy;\n"
        "    }\n"
        "    root.DISEASE_TAXONOMY_2026 = taxonomy;\n"
        "})(typeof window !== 'undefined' ? window : globalThis);\n"
    )
    OUT_JS.write_text(content, encoding="utf-8")
    return OUT_JS


if __name__ == "__main__":
    out = sync()
    print("SYNCED:", out)
