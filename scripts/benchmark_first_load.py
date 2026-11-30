#!/usr/bin/env python3
"""Cold first-load benchmark (Page + Service Worker CDP traffic) for PTDTT Manager."""

from __future__ import annotations

import argparse
import json
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright


PROFILES: dict[str, dict[str, Any]] = {
    "broadband": {
        "label": "Broadband Desktop (1440x900, unthrottled, CPU 1x)",
        "viewport": {"width": 1440, "height": 900},
        "throttle_net": None,
        "cpu_rate": 1,
    },
    "mobile_4g": {
        "label": "Mobile 4G Emulated (390x844, 4Mbps/1.5Mbps, 80ms RTT, CPU 4x)",
        "viewport": {"width": 390, "height": 844},
        "throttle_net": {
            "offline": False,
            "latency": 80,
            "downloadThroughput": 4 * 1024 * 1024 / 8,
            "uploadThroughput": 1.5 * 1024 * 1024 / 8,
        },
        "cpu_rate": 4,
    },
}


def _summarize(values: list[float | int]) -> dict[str, float]:
    if not values:
        return {"median": 0.0, "min": 0.0, "max": 0.0}
    return {
        "median": round(float(statistics.median(values)), 1),
        "min": round(float(min(values)), 1),
        "max": round(float(max(values)), 1),
    }


def run_single(browser: Any, url: str, profile_name: str, cfg: dict[str, Any]) -> dict[str, Any]:
    ctx = browser.new_context(viewport=cfg["viewport"], service_workers="allow")
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)

    page_resps: dict[str, dict[str, Any]] = {}
    sw_resps: dict[tuple[str, str], dict[str, Any]] = {}
    page_wire_total = [0]
    page_decoded_total = [0]
    page_http_cache_hits = [0]
    sw_wire_total = [0]
    sw_req_count = [0]
    sw_http_cache_hits = [0]
    attached_sw_sessions: set[str] = set()
    main_navs: list[float] = []

    def _on_page_resp(params: dict[str, Any]) -> None:
        rid = params.get("requestId", "")
        resp = params.get("response", {})
        page_resps[rid] = {
            "url": resp.get("url", ""),
            "fromDiskCache": bool(resp.get("fromDiskCache")),
            "fromServiceWorker": bool(resp.get("fromServiceWorker")),
            "enc": int(resp.get("encodedDataLength") or 0),
        }

    def _on_page_finish(params: dict[str, Any]) -> None:
        rid = params.get("requestId", "")
        enc = int(params.get("encodedDataLength") or 0)
        info = page_resps.get(rid, {})
        if info.get("fromDiskCache") or info.get("fromServiceWorker"):
            if info.get("fromDiskCache"):
                page_http_cache_hits[0] += 1
            return
        page_wire_total[0] += enc

    def _on_attach(ev: dict[str, Any]) -> None:
        ti = ev.get("targetInfo", {})
        sid = ev.get("sessionId", "")
        if ti.get("type") == "service_worker" and sid:
            attached_sw_sessions.add(sid)
            cdp.send("Target.sendMessageToTarget", {
                "sessionId": sid,
                "message": json.dumps({"id": 101, "method": "Network.enable"}),
            })
            if cfg["throttle_net"]:
                cdp.send("Target.sendMessageToTarget", {
                    "sessionId": sid,
                    "message": json.dumps({
                        "id": 102,
                        "method": "Network.emulateNetworkConditions",
                        "params": cfg["throttle_net"],
                    }),
                })
            cdp.send("Target.sendMessageToTarget", {
                "sessionId": sid,
                "message": json.dumps({"id": 103, "method": "Runtime.runIfWaitingForDebugger"}),
            })

    def _on_sw_msg(ev: dict[str, Any]) -> None:
        sid = ev.get("sessionId", "")
        try:
            msg = json.loads(ev.get("message", "{}"))
        except Exception:
            return
        method = msg.get("method")
        params = msg.get("params") or {}
        if method == "Network.responseReceived":
            rid = params.get("requestId", "")
            resp = params.get("response", {})
            sw_resps[(sid, rid)] = {
                "url": resp.get("url", ""),
                "fromDiskCache": bool(resp.get("fromDiskCache")),
                "fromServiceWorker": bool(resp.get("fromServiceWorker")),
            }
        elif method == "Network.loadingFinished":
            rid = params.get("requestId", "")
            enc = int(params.get("encodedDataLength") or 0)
            info = sw_resps.get((sid, rid), {})
            sw_req_count[0] += 1
            if info.get("fromDiskCache") or info.get("fromServiceWorker"):
                sw_http_cache_hits[0] += 1
                return
            sw_wire_total[0] += enc

    cdp.send("Network.enable")
    cdp.send("Network.setCacheDisabled", {"cacheDisabled": False})
    if cfg["throttle_net"]:
        cdp.send("Network.emulateNetworkConditions", cfg["throttle_net"])
    if cfg["cpu_rate"] > 1:
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": cfg["cpu_rate"]})
    cdp.send("Target.setAutoAttach", {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": False})

    cdp.on("Network.responseReceived", _on_page_resp)
    cdp.on("Network.loadingFinished", _on_page_finish)
    cdp.on("Target.attachedToTarget", _on_attach)
    cdp.on("Target.receivedMessageFromTarget", _on_sw_msg)

    t0 = time.perf_counter()

    def _on_frame_nav(frame: Any) -> None:
        if frame == page.main_frame:
            main_navs.append((time.perf_counter() - t0) * 1000)

    page.on("framenavigated", _on_frame_nav)

    try:
        page.goto(url, wait_until="domcontentloaded", timeout=60000)

        # Wait until login screen is truly interactive on the final settled navigation
        t_login_interactive_ms = None
        deadline = time.perf_counter() + 45.0
        while time.perf_counter() < deadline:
            try:
                ready = page.evaluate("""() => {
                    const u = document.getElementById('login-username');
                    const b = document.querySelector('#login-form .login-btn');
                    if (!u || !b) return false;
                    const ur = u.getBoundingClientRect();
                    const br = b.getBoundingClientRect();
                    return ur.width > 0 && ur.height > 0 && br.width > 0 && br.height > 0 && !u.disabled && !b.disabled;
                }""")
                if ready:
                    # Wait briefly to make sure an early reload isn't about to destroy this document
                    navs_now = len(main_navs)
                    candidate = round((time.perf_counter() - t0) * 1000, 1)
                    page.wait_for_timeout(350)
                    if len(main_navs) == navs_now:
                        t_login_interactive_ms = candidate
                        break
            except Exception:
                pass
            page.wait_for_timeout(50)

        # Wait for SW ready & active cache created (or timeout cleanly at 45s)
        sw_ready_ok = False
        t_sw_installed_ms = None
        sw_deadline = time.perf_counter() + 45.0
        while time.perf_counter() < sw_deadline:
            try:
                ok = page.evaluate("""async () => {
                    if (!('serviceWorker' in navigator)) return false;
                    const reg = await navigator.serviceWorker.getRegistration();
                    if (!reg || !reg.active) return false;
                    const keys = await caches.keys();
                    return keys.some(k => k.startsWith('ptdtt-'));
                }""")
                if ok:
                    t_sw_installed_ms = round((time.perf_counter() - t0) * 1000, 1)
                    sw_ready_ok = True
                    break
            except Exception:
                pass
            page.wait_for_timeout(100)

        # Settle 1.5s to ensure any late navigation or SW fetch finishes
        page.wait_for_timeout(1500)

        nav_perf = page.evaluate("""() => {
            const nav = performance.getEntriesByType('navigation')[0];
            const paints = {};
            for (const p of performance.getEntriesByType('paint')) {
                paints[p.name] = Math.round(p.startTime);
            }
            const res = performance.getEntriesByType('resource');
            const decodedRes = res.reduce((s, r) => s + (r.decodedBodySize || 0), 0);
            const xferRes = res.reduce((s, r) => s + (r.transferSize || 0), 0);
            const cssEntry = res.find(r => r.name.includes('app.bundle.css'));
            return {
                ttfb_ms: nav ? Math.round(nav.responseStart - nav.requestStart) : 0,
                dom_interactive_ms: nav ? Math.round(nav.domInteractive) : 0,
                load_event_ms: nav ? Math.round(nav.loadEventEnd) : 0,
                nav_type: nav ? nav.type : 'unknown',
                nav_decoded: nav ? (nav.decodedBodySize || 0) : 0,
                res_count: res.length,
                res_decoded: decodedRes,
                res_perf_xfer: xferRes,
                css_perf_xfer: cssEntry ? cssEntry.transferSize : 0,
                css_perf_dec: cssEntry ? cssEntry.decodedBodySize : 0,
                fcp_ms: paints['first-contentful-paint'] || 0,
            };
        }""")

        page_decoded_total[0] = int(nav_perf["nav_decoded"] + nav_perf["res_decoded"])
        return {
            "profile": profile_name,
            "main_frame_navigations": len(main_navs),
            "nav_timestamps_ms": [round(x, 1) for x in main_navs],
            "t_login_interactive_ms": t_login_interactive_ms,
            "t_load_event_ms": nav_perf["load_event_ms"],
            "t_sw_installed_ms": t_sw_installed_ms,
            "sw_ready_ok": sw_ready_ok,
            "page_wire_bytes": page_wire_total[0],
            "page_decoded_bytes": page_decoded_total[0],
            "page_http_cache_hits": page_http_cache_hits[0],
            "sw_wire_bytes": sw_wire_total[0],
            "sw_request_count": sw_req_count[0],
            "sw_http_cache_hits": sw_http_cache_hits[0],
            "total_wire_bytes_until_sw_ready": page_wire_total[0] + sw_wire_total[0],
            "ttfb_final_ms": nav_perf["ttfb_ms"],
            "fcp_final_ms": nav_perf["fcp_ms"],
            "final_nav_type": nav_perf["nav_type"],
            "css_perf_xfer": nav_perf["css_perf_xfer"],
            "css_perf_dec": nav_perf["css_perf_dec"],
        }
    finally:
        ctx.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="https://khoaptdtt.info.vn/")
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    results: dict[str, Any] = {
        "url": args.url,
        "runs_per_profile": args.runs,
        "measured_at": datetime.now(timezone.utc).isoformat(),
        "profiles": {},
    }

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            for pname, cfg in PROFILES.items():
                runs = []
                for idx in range(args.runs):
                    r = run_single(browser, args.url, pname, cfg)
                    runs.append(r)
                    print(
                        f"[{pname} #{idx+1}/{args.runs}] navs={r['main_frame_navigations']} "
                        f"login={r['t_login_interactive_ms']}ms load={r['t_load_event_ms']}ms "
                        f"sw={r['t_sw_installed_ms']}ms page={r['page_wire_bytes']/1024:.1f}KB "
                        f"sw_net={r['sw_wire_bytes']/1024:.1f}KB ({r['sw_request_count']} req, {r['sw_http_cache_hits']} disk-hit) "
                        f"total_wire={r['total_wire_bytes_until_sw_ready']/1024:.1f}KB",
                        flush=True,
                    )
                metrics = {
                    "main_frame_navigations": _summarize([r["main_frame_navigations"] for r in runs]),
                    "t_login_interactive_ms": _summarize([r["t_login_interactive_ms"] for r in runs if r["t_login_interactive_ms"] is not None]),
                    "t_load_event_ms": _summarize([r["t_load_event_ms"] for r in runs]),
                    "t_sw_installed_ms": _summarize([r["t_sw_installed_ms"] for r in runs if r["t_sw_installed_ms"] is not None]),
                    "page_wire_bytes": _summarize([r["page_wire_bytes"] for r in runs]),
                    "sw_wire_bytes": _summarize([r["sw_wire_bytes"] for r in runs]),
                    "sw_request_count": _summarize([r["sw_request_count"] for r in runs]),
                    "sw_http_cache_hits": _summarize([r["sw_http_cache_hits"] for r in runs]),
                    "total_wire_bytes_until_sw_ready": _summarize([r["total_wire_bytes_until_sw_ready"] for r in runs]),
                    "page_decoded_bytes": _summarize([r["page_decoded_bytes"] for r in runs]),
                    "css_perf_xfer": _summarize([r["css_perf_xfer"] for r in runs]),
                    "css_perf_dec": _summarize([r["css_perf_dec"] for r in runs]),
                }
                results["profiles"][pname] = {
                    "label": cfg["label"],
                    "summary": metrics,
                    "runs": runs,
                }
        finally:
            browser.close()

    out_path.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nSaved benchmark report -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
