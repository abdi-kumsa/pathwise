"""
Request metrics for the Platform health page — kept in memory, per process.

Every API request is recorded as (time, route group, route, status, duration).
The newest MAX_EVENTS are kept, which at demo traffic covers days; nothing is
written to disk and nothing leaves the process. A restart starts the counts
again, and the page says so.

Process figures (CPU, memory, load) come from /proc on Linux (the container)
and from psutil when it happens to be installed; otherwise they are left out
rather than guessed.
"""
from __future__ import annotations

import os
import threading
import time
from collections import deque

MAX_EVENTS = 50_000
SLOW_MS = 2000          # a request this slow is counted as a timeout risk
ERROR_KIND = {
    400: "Bad request", 401: "Sign-in required or expired", 403: "Not allowed for this role",
    404: "Not found", 405: "Wrong method", 409: "Conflict", 422: "Invalid input",
    429: "Too many requests (rate limit)", 500: "Server error", 502: "Bad gateway",
    503: "Service unavailable", 504: "Timed out upstream",
}
_events: deque = deque(maxlen=MAX_EVENTS)
_lock = threading.Lock()
_STARTED = time.time()

# Requests that are not part of using the platform.
_SKIP_PREFIXES = ("/docs", "/redoc", "/openapi.json", "/favicon")


def group_of(path: str) -> str:
    """'/api/model1/forecast' -> 'model1'; '/health' -> 'health'."""
    parts = [p for p in path.split("/") if p]
    if not parts:
        return "root"
    if parts[0] == "api":
        return parts[1] if len(parts) > 1 else "api"
    return parts[0]


def record(path: str, route: str | None, status: int, duration_ms: float) -> None:
    if path.startswith(_SKIP_PREFIXES):
        return
    # Paths no route matched (scanners, typos) share one bucket, so they
    # cannot grow the table without limit.
    grp, label = (group_of(path), route) if route else ("unmatched", "(no matching route)")
    with _lock:
        _events.append((time.time(), grp, label, int(status), float(duration_ms)))


def reset() -> None:
    with _lock:
        _events.clear()


def _pct(sorted_values: list[float], q: float) -> float | None:
    if not sorted_values:
        return None
    k = (len(sorted_values) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(sorted_values) - 1)
    return round(sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (k - lo), 1)


def _summary(durations: list[float]) -> dict:
    d = sorted(durations)
    return {
        "requests": len(d),
        "p50_ms": _pct(d, 0.50),
        "p95_ms": _pct(d, 0.95),
        "p99_ms": _pct(d, 0.99),
        "max_ms": round(d[-1], 1) if d else None,
    }


def _status_class(code: int) -> str:
    if code >= 500:
        return "5xx"
    if code >= 400:
        return "4xx"
    if code >= 300:
        return "3xx"
    return "2xx"


# ── process figures ──────────────────────────────────────────────────────────
_cpu_prev: dict = {}


def _proc_cpu_pct() -> float | None:
    """Process CPU since the previous call, as a % of one core."""
    try:
        with open("/proc/self/stat") as fh:
            fields = fh.read().rsplit(")", 1)[1].split()
        ticks = int(fields[11]) + int(fields[12])          # utime + stime
        hz = os.sysconf("SC_CLK_TCK")
    except Exception:
        try:
            import psutil  # type: ignore
            return round(psutil.Process().cpu_percent(interval=None), 1)
        except Exception:
            return None
    now = time.monotonic()
    prev = _cpu_prev.get("v")
    _cpu_prev["v"] = (now, ticks)
    if prev is None:
        # First call: average since the process started.
        try:
            with open("/proc/uptime") as fh:
                up = float(fh.read().split()[0])
            start = int(fields[19]) / hz
            elapsed = max(up - start, 1e-6)
        except Exception:
            return None
        return round(ticks / hz / elapsed * 100, 1)
    dt = max(now - prev[0], 1e-6)
    return round((ticks - prev[1]) / hz / dt * 100, 1)


def _meminfo() -> dict:
    out: dict = {}
    try:
        with open("/proc/self/status") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    out["process_rss_mb"] = round(int(line.split()[1]) / 1024, 1)
        with open("/proc/meminfo") as fh:
            info = {ln.split(":")[0]: int(ln.split()[1]) for ln in fh if ln.split()[1:2]}
        total, avail = info.get("MemTotal"), info.get("MemAvailable")
        if total:
            out["system_total_mb"] = round(total / 1024)
            out["system_used_pct"] = round((total - (avail or 0)) / total * 100, 1)
    except Exception:
        try:
            import psutil  # type: ignore
            vm = psutil.virtual_memory()
            out = {
                "process_rss_mb": round(psutil.Process().memory_info().rss / 1048576, 1),
                "system_total_mb": round(vm.total / 1048576),
                "system_used_pct": round(vm.percent, 1),
            }
        except Exception:
            pass
    return out


def process() -> dict:
    out = {"cpu_pct": _proc_cpu_pct(), "cpu_cores": os.cpu_count(), **_meminfo()}
    try:
        out["load_1m"] = round(os.getloadavg()[0], 2)
    except (AttributeError, OSError):
        out["load_1m"] = None
    return out


# ── snapshot for the page ────────────────────────────────────────────────────
def snapshot(minutes: int = 60) -> dict:
    with _lock:
        events = list(_events)
    now = time.time()
    since = now - minutes * 60
    window = [e for e in events if e[0] >= since]

    status_mix: dict[str, int] = {"2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0}
    by_group: dict[str, list[float]] = {}
    by_group_err: dict[str, int] = {}
    by_route: dict[str, list[float]] = {}
    by_code: dict[int, int] = {}
    slow = 0
    for _, grp, route, code, ms in window:
        status_mix[_status_class(code)] += 1
        if code >= 400:
            by_code[code] = by_code.get(code, 0) + 1
        if ms >= SLOW_MS:
            slow += 1
        by_group.setdefault(grp, []).append(ms)
        by_route.setdefault(route, []).append(ms)
        if code >= 500:
            by_group_err[grp] = by_group_err.get(grp, 0) + 1

    # Requests per minute, oldest first, with errors split out.
    per_min: list[dict] = []
    start_min = int(since // 60)
    buckets = {m: [0, 0, []] for m in range(start_min, int(now // 60) + 1)}
    for ts, _, _, code, ms in window:
        b = buckets.get(int(ts // 60))
        if b is not None:
            b[0] += 1
            b[1] += code >= 400
            b[2].append(ms)
    for m, (n, err, durs) in sorted(buckets.items()):
        per_min.append({
            "t": m * 60, "minute": time.strftime("%H:%M", time.gmtime(m * 60)),
            "requests": n, "errors": err, "p95_ms": _pct(sorted(durs), 0.95),
        })

    groups = [{"group": g, **_summary(d), "errors_5xx": by_group_err.get(g, 0)}
              for g, d in by_group.items()]
    groups.sort(key=lambda r: -r["requests"])
    slow = [{"route": r, **_summary(d)} for r, d in by_route.items()]
    slow.sort(key=lambda r: -(r["p95_ms"] or 0))

    total = len(window)
    return {
        "window_minutes": minutes,
        "since_start_seconds": int(now - _STARTED),
        "overall": _summary([e[4] for e in window]),
        "requests_per_minute": round(total / max(min(minutes * 60, now - _STARTED), 1) * 60, 2),
        "error_rate_pct": round((status_mix["4xx"] + status_mix["5xx"]) / total * 100, 2) if total else 0.0,
        "server_error_rate_pct": round(status_mix["5xx"] / total * 100, 2) if total else 0.0,
        "status_mix": status_mix,
        "errors_by_kind": [
            {"code": c, "kind": ERROR_KIND.get(c, "Other client error" if c < 500 else "Other server error"),
             "count": n} for c, n in sorted(by_code.items(), key=lambda t: -t[1])
        ],
        "slow_requests": slow,
        "slow_threshold_ms": SLOW_MS,
        "by_group": groups[:12],
        "slowest_routes": slow[:8],
        "per_minute": per_min[-minutes:],
        "process": process(),
        "recorded_total": len(events),
        "note": "Measured inside this API process since it last started; kept in memory only.",
    }
