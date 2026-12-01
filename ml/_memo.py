"""
Request-path memoisation for the Ethiopia forecast functions.

Every Model 1/2/3 widget re-runs the same per-series fits (152 enrollment
series, 224 employment series, 112 vacancy series). One page view could call
`forecast_unconstrained` three or four times through different paths, and
`forecast_employment` alone takes ~6 s. Results only change when the parquets
change, so they are cached for TTL_SECONDS, matching the dataset reader cache
in backend/services/_datasets.py.

Two properties matter more than the hit rate:

* Callers receive a copy. Many call sites add columns to the frame they get
  back; without a copy one request would corrupt the next request's input.
* Concurrent misses on the same key compute once. Without the per-key lock,
  N simultaneous cold requests run N identical fits that fight over the GIL,
  which is why latency grew roughly tenfold with three users.

Calls with an unhashable argument (e.g. a scenario passing its own DataFrame)
bypass the cache entirely.

TTL is longer than the 5-minute dataset cache because the inputs only change
when a parquet is replaced, which is followed by a restart or clear(). It is
a ceiling on staleness, not a freshness requirement.

Entries are refreshed in the background before they expire (refresh_stale,
driven by a loop in backend/main.py), so a request never pays for a cold
fit after the first warm-up. On a half-CPU hosting plan a cold admin
dashboard took over a minute, past the browser's timeout; a warm one takes
under a second. Entries nobody has read for a full TTL are evicted instead
of refreshed, so per-filter keys do not accumulate work forever.
"""
from __future__ import annotations

import copy
import functools
import threading
import time

import pandas as pd

TTL_SECONDS = 7200

# key -> (stamp, result, fn, args, kwargs). fn/args/kwargs let refresh_stale
# recompute the entry without the caller.
_store: dict = {}
_last_access: dict = {}
_locks: dict = {}
_locks_guard = threading.Lock()


def _copy(value):
    if isinstance(value, pd.DataFrame):
        return value.copy(deep=True)
    if isinstance(value, (dict, list, tuple)):
        return copy.deepcopy(value)
    return value


def _lock_for(key) -> threading.Lock:
    with _locks_guard:
        lock = _locks.get(key)
        if lock is None:
            lock = _locks[key] = threading.Lock()
        return lock


def memo(fn):
    """Cache `fn` for TTL_SECONDS keyed on its arguments; return copies."""
    prefix = (fn.__module__, fn.__qualname__)

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        key = (*prefix, args, tuple(sorted(kwargs.items())))
        try:
            hash(key)
        except TypeError:
            return fn(*args, **kwargs)

        now = time.monotonic()
        _last_access[key] = now
        entry = _store.get(key)
        if entry and (now - entry[0]) < TTL_SECONDS:
            return _copy(entry[1])

        with _lock_for(key):
            # Another thread may have filled it while this one waited.
            entry = _store.get(key)
            if entry and (time.monotonic() - entry[0]) < TTL_SECONDS:
                return _copy(entry[1])
            result = fn(*args, **kwargs)
            _store[key] = (time.monotonic(), result, fn, args, kwargs)
            return _copy(result)

    wrapper.uncached = fn
    return wrapper


def refresh_stale(margin_seconds: float = 900) -> dict:
    """Recompute entries within `margin_seconds` of expiry; evict unread ones.

    Meant for a background thread. An entry that nobody has read for a whole
    TTL is dropped rather than recomputed. Each recomputation runs under the
    entry's lock, so a request arriving mid-refresh waits for the fresh value
    rather than starting a duplicate fit. Returns counts for the log.
    """
    now = time.monotonic()
    refreshed = evicted = failed = 0
    for key, entry in list(_store.items()):
        stamp = entry[0]
        if now - stamp < TTL_SECONDS - margin_seconds:
            continue
        if now - _last_access.get(key, stamp) > TTL_SECONDS:
            _store.pop(key, None)
            _last_access.pop(key, None)
            evicted += 1
            continue
        fn, args, kwargs = entry[2], entry[3], entry[4]
        try:
            with _lock_for(key):
                result = fn(*args, **kwargs)
                _store[key] = (time.monotonic(), result, fn, args, kwargs)
            refreshed += 1
        except Exception:
            failed += 1
    return {"refreshed": refreshed, "evicted": evicted, "failed": failed}


def clear() -> None:
    """Drop every cached result. Call after a retrain or a data refresh."""
    _store.clear()
    _last_access.clear()
