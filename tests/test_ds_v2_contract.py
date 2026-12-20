"""Contract tests for Design System v2 foundation (FEAT-335).

Validates isolation via CSS @layer, hard token/color/motion/overflow rules,
build-css.sh wiring, app.bundle.css inclusion, AA surgical approach palette,
accessibility focus/tabular-nums, and touch target minimums.
"""
from __future__ import annotations

import pathlib
import re
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DS_DIR = REPO_ROOT / "css" / "ds"
DS_FILES = ("tokens.css", "layout.css", "components.css", "surgery-form.css")
FORBIDDEN_TEAL = ("#0891b2", "#0d9488", "#14b8a6", "#0f766e", "#0e7490", "#06b6d4")
REQUIRED_APPROACH_PAIRS = (
    ("#a90042", "#ffffff"),  # Mổ mở
    ("#34a357", "#111542"),  # Nội soi
    ("#7c4cd5", "#ffffff"),  # NSTH
    ("#333c83", "#ffffff"),  # Robot
)


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


class TestDesignSystemV2Contract(unittest.TestCase):
    def test_ds_files_exist_and_wrapped_in_layer(self) -> None:
        expected_layers = {
            "tokens.css": "@layer tokens",
            "layout.css": "@layer layout",
            "components.css": "@layer components",
            "surgery-form.css": "@layer components",
        }
        for name in DS_FILES:
            path = DS_DIR / name
            self.assertTrue(path.is_file(), f"Missing css/ds/{name}")
            txt = _strip_comments(path.read_text(encoding="utf-8"))
            self.assertIn(expected_layers[name], txt, f"css/ds/{name} must wrap rules in {expected_layers[name]}")
        tokens_txt = _strip_comments((DS_DIR / "tokens.css").read_text(encoding="utf-8"))
        self.assertIn("@layer reset, tokens, layout, components;", tokens_txt)

    def test_wired_in_build_css_after_variables_and_in_bundle(self) -> None:
        build_sh = (REPO_ROOT / "build-css.sh").read_text(encoding="utf-8")
        var_pos = build_sh.find("css/variables.css")
        base_pos = build_sh.find("css/base.css")
        self.assertGreater(var_pos, -1)
        self.assertGreater(base_pos, var_pos)
        prev = var_pos
        for name in DS_FILES:
            marker = f"css/ds/{name}"
            pos = build_sh.find(marker)
            self.assertGreater(pos, prev, f"{marker} must appear in order after css/variables.css")
            self.assertLess(pos, base_pos, f"{marker} must appear before css/base.css")
            prev = pos

        bundle = (REPO_ROOT / "css" / "app.bundle.css").read_text(encoding="utf-8")
        for token in (
            "@layer reset,tokens,layout,components;",
            "--ds-ap-mo-bg:#A90042",
            "--ds-bg-canvas:#0C1022",
            ".ds-sheet-overlay",
            ".ds-table",
            ".ds-btn-primary",
            ".ds-stepper",
            ".ds-day-grid",
            ".ds-dvkt-opt",
            ".ds-doc-tile",
        ):
            self.assertIn(token, bundle, f"Missing {token!r} in css/app.bundle.css")

    def test_zero_important_zero_transition_all_zero_overflow_x_hidden_zero_100vw(self) -> None:
        for name in DS_FILES:
            raw = (DS_DIR / name).read_text(encoding="utf-8")
            stripped = _strip_comments(raw)
            self.assertNotIn("!important", raw.lower(), f"!important forbidden in css/ds/{name}")
            self.assertIsNone(
                re.search(r"transition\s*:\s*all\b", stripped, flags=re.I),
                f"transition: all forbidden in css/ds/{name}",
            )
            self.assertNotIn("100vw", stripped.lower(), f"100vw forbidden in css/ds/{name}")
            self.assertIsNone(
                re.search(r"overflow-x\s*:\s*hidden\b", stripped, flags=re.I),
                f"overflow-x: hidden forbidden in css/ds/{name}",
            )

    def test_zero_raw_colors_outside_tokens_and_zero_teal(self) -> None:
        color_pat = re.compile(r"#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(", flags=re.I)
        for name in DS_FILES:
            raw = (DS_DIR / name).read_text(encoding="utf-8")
            stripped = _strip_comments(raw)
            lower = raw.lower()
            for teal in FORBIDDEN_TEAL:
                self.assertNotIn(teal, lower, f"Forbidden Teal {teal} found in css/ds/{name}")
            if name != "tokens.css":
                hits = color_pat.findall(stripped)
                self.assertEqual(hits, [], f"Raw color literals outside tokens.css in css/ds/{name}: {hits}")

    def test_tokens_brand_dark_mode_color_scheme_and_4_approach_colors(self) -> None:
        tokens = _strip_comments((DS_DIR / "tokens.css").read_text(encoding="utf-8")).lower()
        self.assertIn("#1d2357", tokens)
        self.assertIn("#0c1022", tokens)
        self.assertIn("color-scheme: light", tokens)
        self.assertIn("color-scheme: dark", tokens)
        for bg, fg in REQUIRED_APPROACH_PAIRS:
            self.assertIn(bg, tokens, f"Missing approach background {bg}")
            self.assertIn(fg, tokens, f"Missing approach text {fg}")
        self.assertIn("--ds-ap-mo-bg: #a90042", tokens)
        self.assertIn("--ds-ap-mo-on: #ffffff", tokens)
        self.assertIn("--ds-ap-noisoi-bg: #34a357", tokens)
        self.assertIn("--ds-ap-noisoi-on: #111542", tokens)
        self.assertIn("--ds-ap-nsth-bg: #7c4cd5", tokens)
        self.assertIn("--ds-ap-nsth-on: #ffffff", tokens)
        self.assertIn("--ds-ap-robot-bg: #333c83", tokens)
        self.assertIn("--ds-ap-robot-on: #ffffff", tokens)

    def test_a11y_focus_visible_reduced_motion_tabular_nums_and_touch_targets(self) -> None:
        tokens = _strip_comments((DS_DIR / "tokens.css").read_text(encoding="utf-8"))
        layout = _strip_comments((DS_DIR / "layout.css").read_text(encoding="utf-8"))
        components = _strip_comments((DS_DIR / "components.css").read_text(encoding="utf-8"))
        surgery = _strip_comments((DS_DIR / "surgery-form.css").read_text(encoding="utf-8"))

        # Touch target tokens >= 44px / 48px / 52px
        self.assertRegex(tokens, r"--ds-touch-sm:\s*(4[4-9]|[5-9]\d)px")
        self.assertRegex(tokens, r"--ds-touch-md:\s*(4[8-9]|[5-9]\d)px")
        self.assertRegex(tokens, r"--ds-touch-lg:\s*(5[2-9]|[6-9]\d)px")

        # Required classes & features
        for cls in (
            ".ds-page",
            ".ds-board-head",
            ".ds-kpis",
            ".ds-kpi-tile",
            ".ds-table-wrap",
            ".ds-table",
            ".ds-sheet-overlay",
            ".ds-sheet",
        ):
            self.assertIn(cls, layout, f"Missing {cls} in layout.css")
        self.assertIn("tabular-nums", layout)
        self.assertIn("--ds-app-vh", layout)

        for cls in (
            ".ds-btn",
            ".ds-btn-primary",
            ".ds-btn-secondary",
            ".ds-btn-ghost",
            ".ds-btn-sm",
            ".ds-btn-md",
            ".ds-btn-lg",
            ".ds-badge-mo",
            ".ds-badge-noisoi",
            ".ds-badge-nsth",
            ".ds-badge-robot",
            ".ds-field",
            ".ds-input",
            ".ds-textarea",
            ".ds-select",
            ".ds-seg",
            ".ds-chip",
            ".ds-switch-tile",
            ".ds-banner",
            ".ds-panel",
            ".ds-toast",
            ":focus-visible",
            "@media (prefers-reduced-motion: reduce)",
        ):
            self.assertIn(cls, components, f"Missing {cls} in components.css")

        for cls in (
            ".ds-stepper",
            ".ds-step-btn",
            ".ds-group",
            ".ds-row-patient",
            ".ds-day-grid",
            ".ds-age-pill",
            ".ds-robot-drawer",
            ".ds-capacity-meter",
            ".ds-dvkt-list",
            ".ds-dvkt-opt",
            ".ds-dur-bar",
            ".ds-doc-box",
            ".ds-doc-grid",
            ".ds-doc-tile",
        ):
            self.assertIn(cls, surgery, f"Missing {cls} in surgery-form.css")
        self.assertIn("repeat(7,", surgery)
        self.assertIn("repeat(4,", surgery)

        # Ensure every font-size declaration in css/ds/*.css respects >= 12px floor (0.8rem on 15px root)
        for name in DS_FILES:
            txt = _strip_comments((DS_DIR / name).read_text(encoding="utf-8"))
            for m in re.finditer(r"font-size\s*:\s*([0-9.]+)(rem|px)", txt):
                val, unit = float(m.group(1)), m.group(2)
                if unit == "px":
                    self.assertGreaterEqual(val, 12.0, f"Font size {val}px < 12px in css/ds/{name}")
                else:
                    self.assertGreaterEqual(val, 0.8, f"Font size {val}rem < 0.8rem (12px) in css/ds/{name}")

    def test_build_stamps_synchronized(self) -> None:
        index_html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        sw_js = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        store_js = (REPO_ROOT / "js" / "store.js").read_text(encoding="utf-8")
        sw_ver = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", index_html)
        req_ver = re.search(r"REQUIRED_VER\s*=\s*'(\d+)'", index_html)
        css_ver = re.search(r"css/app\.bundle\.css\?v=(\d+)", index_html)
        cache_ver = re.search(r"const\s+CACHE_VERSION\s*=\s*'(\d+)'", sw_js)
        client_ver = re.search(r"const\s+CLIENT_BUILD\s*=\s*(\d+)", store_js)
        self.assertTrue(all([sw_ver, req_ver, css_ver, cache_ver, client_ver]))
        stamps = {m.group(1) for m in (sw_ver, req_ver, css_ver, cache_ver, client_ver)}
        self.assertEqual(len(stamps), 1, f"Build stamps out of sync: {stamps}")
        self.assertIn("const CACHE_NAME = 'ptdtt-v' + CACHE_VERSION;", sw_js)


if __name__ == "__main__":
    unittest.main()
