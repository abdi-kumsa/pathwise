"""
What models the platform runs, and whether each is loaded.

The Ethiopia models are fitted from the data tables on request and kept in
the forecast memo (ml/_memo.py); the startup prewarm fills it. "Loaded" means
the fitted result is in memory now, so a dashboard request answers without
refitting. "Warming up" means it will be fitted on the next request.

Replaces the old "Models loaded: n/a" card, which only counted the switched-off
US artefacts and so said nothing about the models actually in use.
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

ESTIMATOR = {
    "seasonal_naive": "last observed value",
    "historical_mean": "series average",
    "drift": "trend",
    "damped_trend": "damped trend",
    "pooled_ridge": "pooled regression",
}


def _memo_entry(fn_name: str, module: str):
    """Newest memo entry for a function, or None."""
    from ml import _memo
    best = None
    for key, entry in list(_memo._store.items()):
        stamp = entry[0]
        if len(key) >= 2 and key[0] == module and key[1] == fn_name:
            if best is None or stamp > best:
                best = stamp
    return best


def _fitted_at(stamp) -> str | None:
    if stamp is None:
        return None
    age = time.monotonic() - stamp
    return (datetime.now(timezone.utc) - timedelta(seconds=age)).isoformat(timespec="seconds")


def _accuracy(target: str) -> dict:
    try:
        from ml.forecasting import accuracy_summary
        s = accuracy_summary(target)
    except Exception:
        return {}
    h1 = s.get("by_horizon", {}).get("1", {})
    return {
        "method_1y": ESTIMATOR.get(h1.get("selected_model"), h1.get("selected_model")),
        "methods": {h: ESTIMATOR.get(v.get("selected_model"), v.get("selected_model"))
                    for h, v in s.get("by_horizon", {}).items()},
        "error_reduction_vs_naive_pct": (round(h1["skill_vs_naive"] * 100, 1)
                                         if h1.get("skill_vs_naive") is not None else None),
        "interval_coverage_pct": (round(h1["interval_coverage"] * 100, 1)
                                  if h1.get("interval_coverage") is not None else None),
        "backtests": h1.get("n_backtest"),
    }


def _series(target: str) -> int | None:
    try:
        from ml.forecasting import TARGETS, panel
        t = TARGETS[target]
        return int(panel(t).groupby(list(t.keys)).ngroups)
    except Exception:
        return None


def registry() -> dict:
    m1 = _memo_entry("forecast_unconstrained", "ml.model1.layer1_demand") or _memo_entry("forecast", "ml.forecasting")
    m2e = _memo_entry("forecast_employment", "ml.model2.forecast")
    m2v = _memo_entry("forecast_vacancies", "ml.model2.forecast")
    m2s = _memo_entry("forecast_skills", "ml.model2.forecast")
    m3 = _memo_entry("_baseline_supply", "ml.model3.supply")

    def entry(id_, name, predicts, stamp, target=None, kind="forecast", extra=None):
        row = {
            "id": id_, "name": name, "predicts": predicts, "kind": kind,
            "status": "loaded" if stamp is not None or kind == "rules" else "warming",
            "fitted_at": _fitted_at(stamp),
        }
        if target:
            row["target"] = target
            row["series"] = _series(target)
            row.update(_accuracy(target))
        if extra:
            row.update(extra)          # may override status (AHP without saved weights)
        return row

    rules = {}
    try:
        from ml.model1.layer2_constraints import explain_rules
        rules = {"rules": explain_rules().get("order", [])}
    except Exception:
        pass
    ahp = {}
    try:
        from services import ahp_service
        latest = ahp_service.latest() or {}
        w = latest.get("weights")
        ahp = {"consistency_ratio": latest.get("consistency_ratio"),
               "criteria": len(w) if isinstance(w, (list, dict)) else None,
               "status": "loaded" if w else "not configured"}
    except Exception:
        pass

    models = [
        entry("m1_demand", "Model 1 · Student demand", "Applications per programme and university, 1–5 years ahead",
              m1, "M1.applications"),
        entry("m1_constraints", "Model 1 · Constrained enrolment",
              "Seats after exam eligibility, quotas, capacity and the 70:30 directive", m1, kind="rules", extra=rules),
        entry("m2_employment", "Model 2 · Employment demand", "Employment by region and sector", m2e, "M2.employment_demand"),
        entry("m2_vacancies", "Model 2 · Vacancies", "Graduate-entry openings by region and occupation", m2v, "M2.vacancies"),
        entry("m2_skills", "Model 2 · Skill shortages", "Skill-shortage index by field (0–1)", m2s, "M2.skill_shortages"),
        entry("m3_gap", "Model 3 · Supply and demand gap",
              "Expected graduates (cohort-lagged) against labour demand, by field and region", m3),
        entry("m3_scenarios", "Model 3 · Policy scenarios", "What-if runs: quota, capacity, placement rule, priority fields",
              m3, kind="rules"),
        entry("ahp", "AHP priority weights", "Expert pairwise weights for ranking (kept separate from learned importance)",
              None, kind="rules", extra=ahp),
    ]
    return {
        "models": models,
        "loaded": sum(1 for m in models if m["status"] == "loaded"),
        "total": len(models),
        "legacy_us_models": "switched off",
        "note": "Ethiopia models are fitted from the data tables and kept in memory; "
                "the leftover US models (placement, salary, LSTM, Prophet) are switched off.",
    }
