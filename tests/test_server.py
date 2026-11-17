#!/usr/bin/env python3
"""Smoke test for server.py handler MIME types and local workspace assets."""
import io
import os
import sys
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import server  # noqa: E402

# 1. Verify CLI help exits cleanly
res = subprocess.run(
    [sys.executable, os.path.join(ROOT, "server.py"), "--help"],
    capture_output=True,
    text=True,
    check=True,
)
assert "ScriptSolo" in res.stdout

# 2. Verify all required web assets exist and resolve to strict MIME types
expected_assets = {
    "index.html": "text/html",
    "styles/main.css": "text/css",
    "src/app.js": "application/javascript",
    "src/elements.js": "application/javascript",
    "src/shortcuts.js": "application/javascript",
    "src/model.js": "application/javascript",
    "src/formats.js": "application/javascript",
}

handler_cls = server.ScriptSoloHandler
for rel_path, expected_mime in expected_assets.items():
    full_path = os.path.join(ROOT, rel_path)
    assert os.path.isfile(full_path), f"Missing asset: {rel_path}"
    ext = os.path.splitext(rel_path)[1]
    mapped = handler_cls.extensions_map.get(ext, "")
    assert expected_mime in mapped, f"MIME mismatch for {rel_path}: {mapped}"

print("SERVER_SMOKE_TEST_PASSED: CLI help, all 7 assets, and MIME mappings verified.")
