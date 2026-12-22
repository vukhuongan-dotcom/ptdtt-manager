"""Contract tests for Track 1 Clinical Motion Primitives (FEAT-372)."""
from __future__ import annotations

import pathlib
import re
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent


def _strip_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)


class TestFeat372Track1MotionPrimitives(unittest.TestCase):
    def test_html_track_and_auth_gated_loader(self) -> None:
        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('<html lang="vi" data-mp-track="clinical">', html)

        # Must be inside <template id="ptdtt-clinical-scripts"> (auth-gated)
        tpl_m = re.search(
            r'<template id="ptdtt-clinical-scripts">(.*?)</template>',
            html,
            flags=re.S,
        )
        self.assertIsNotNone(tpl_m)
        self.assertIn("js/motion-primitives.js?v=", tpl_m.group(1))

        # Must NOT be loaded eagerly on Login screen
        outside_tpl = html[: tpl_m.start()] + html[tpl_m.end() :]
        self.assertNotIn("motion-primitives.js", outside_tpl)

        # Must be registered in sw.js VERSIONED_CORE_PATHS
        sw_txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        m_core = re.search(r"VERSIONED_CORE_PATHS\s*=\s*new Set\(\[(.*?)\]\)", sw_txt, re.S)
        self.assertIsNotNone(m_core)
        self.assertIn("'/js/motion-primitives.js'", m_core.group(1))

    def test_css_isolation_and_strict_track1_constraints(self) -> None:
        css_path = REPO_ROOT / "css" / "motion-primitives.css"
        self.assertTrue(css_path.is_file())
        raw_css = css_path.read_text(encoding="utf-8")
        css = _strip_comments(raw_css)

        # No forbidden patterns
        self.assertIsNone(re.search(r"transition\s*:\s*all\b", css, flags=re.I))
        self.assertNotIn("100vw", css.lower())
        self.assertIsNone(re.search(r"overflow-x\s*:\s*hidden\b", css, flags=re.I))
        self.assertNotIn("mp-theme-wipe", css)
        self.assertNotIn("theme-vt-active", css)

        # No Track 2 selectors
        for forbidden in (
            "data-mp-tilt",
            "data-mp-magnetic",
            "data-mp-ripple",
            "data-mp-topography",
            "data-mp-split-text",
            "data-mp-rotate-text",
            "data-mp-highlight-text",
            "data-mp-image-zoom",
        ):
            self.assertNotIn(forbidden, css, f"Track 2 selector leaked into CSS: {forbidden}")

        # No forbidden Teal hexes
        for teal in ("#0891b2", "#0d9488", "#14b8a6", "#0f766e", "#0e7490", "#06b6d4"):
            self.assertNotIn(teal, css.lower())

        # Hover scoped to fine pointer
        if ":hover" in css:
            self.assertIn("@media (hover: hover) and (pointer: fine)", css)

        # Wired in build-css.sh before css/print.css & included in app.bundle.css
        build_sh = (REPO_ROOT / "build-css.sh").read_text(encoding="utf-8")
        mp_pos = build_sh.find("css/motion-primitives.css")
        print_pos = build_sh.find("css/print.css")
        self.assertGreater(mp_pos, -1)
        self.assertLess(mp_pos, print_pos)

        bundle = (REPO_ROOT / "css" / "app.bundle.css").read_text(encoding="utf-8")
        self.assertIn(".mp-highlight-pill", bundle)
        self.assertIn(".mp-digit-track", bundle)
        self.assertIn("mp-export-freeze", bundle)

    def test_base_css_retains_single_reduced_motion_block_and_print_freeze(self) -> None:
        base_css = (REPO_ROOT / "css" / "base.css").read_text(encoding="utf-8")
        self.assertEqual(base_css.count("@media (prefers-reduced-motion: reduce)"), 1)
        self.assertIn("@keyframes ptdtt-theme-wipe", base_css)

        print_css = (REPO_ROOT / "css" / "print.css").read_text(encoding="utf-8")
        self.assertIn(".mp-highlight-pill", print_css)
        self.assertIn(".mp-copy-check-badge", print_css)

    def test_js_runtime_exports_and_track1_purity(self) -> None:
        js_txt = (REPO_ROOT / "js" / "motion-primitives.js").read_text(encoding="utf-8")
        for api in (
            "init:",
            "hydrate:",
            "syncHighlights:",
            "flashCopied:",
            "freezeForExport:",
            "updateSlidingNumber:",
            "setTempo:",
            "setReducedMotion:",
            "isReducedMotion:",
            "resetNumberCache:",
        ):
            self.assertIn(api, js_txt)
        self.assertIn("root.dataset.mpTrack = 'clinical'", js_txt)
        self.assertIn("pruneObservers", js_txt)
        for forbidden in (
            "initMagneticAndTilt",
            "initRipples",
            "initTopography",
            "initRotateText",
            "initImageZoom",
            "triggerThemeTransition",
            "data-mp-tilt",
            "data-mp-magnetic",
        ):
            self.assertNotIn(forbidden, js_txt, f"Track 2/duplicate code leaked into JS: {forbidden}")


if __name__ == "__main__":
    unittest.main()
