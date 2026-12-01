"""
Model 2 service wrapper — labour-market forecasts for the MoL / MoE request path.

Rules and estimators stay in ml/model2 so they can be unit-tested without FastAPI.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Iterable

import pandas as pd

_ROOT = Path(__file__).resolve().parent.parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from ml.features.model2 import c3_formal_informal, c4_vacancies, c6_public, c7_fdi, c9_demographics
from ml.model2.forecast import DIMENSIONS, TARGETS, forecast_all, forecast_vacancies, group_forecast
from ml.model2.formal_informal import CAVEAT as ABSORPTION_CAVEAT
from ml.model2.formal_informal import COUNTS as ABSORPTION_COUNTS
from ml.model2.formal_informal import forecast_absorption
from ml.model2.skills import skills_shortage
from ml.model2.structural_breaks import park_openings
from ml.forecasting import TARGETS as ENGINE_TARGETS
from ml.forecasting import history

try:
    from services import _datasets as ds
    from services._cache import ttl_cache
except ImportError:  # imported as backend.services.* from the repo root
    from backend.services import _datasets as ds
    from backend.services._cache import ttl_cache

DIMENSIONS = DIMENSIONS
TARGETS = TARGETS

_CALIBRATION = _ROOT / "data" / "ethiopia" / "reference" / "calibration.yaml"


@ttl_cache
def review_estimate_note(key: str) -> str:
    """The rule behind one of the December 2026 review series, quoted from
    calibration.yaml (section review_2026_12) so the page can print it next to
    the chart instead of presenting an estimate as an observed figure."""
    try:
        import yaml
        doc = yaml.safe_load(_CALIBRATION.read_text(encoding="utf-8")) or {}
        entry = (doc.get("review_2026_12") or {}).get(key) or {}
        note = " ".join(str(entry.get("note") or "").split())
    except Exception:
        note = ""
    return note or "Simulated estimate without a published anchor (calibration.yaml, review_2026_12)."


def as_records(df: pd.DataFrame | None) -> list[dict]:
    """JSON-safe records. Concatenated forecasts carry NaN in unused targets,
    and FastAPI's encoder rejects NaN."""
    if df is None or getattr(df, "empty", True):
        return []
    return json.loads(df.to_json(orient="records"))


def labour_forecast(horizon: int = 3, dimensions: Iterable[str] | None = None) -> pd.DataFrame:
    raw = forecast_all(horizon=horizon)
    if dimensions:
        return group_forecast(raw, dimensions)
    return raw


_HISTORY_TARGETS = (("M2.employment_demand", "employment_demand"), ("M2.vacancies", "vacancies"))


def forecast_history(dimensions: Iterable[str] | None = None) -> pd.DataFrame:
    """Observed employment and vacancies the Model 2 forecast continues.

    A target is included only when its own series keys cover every requested
    dimension: an occupation grain carries vacancies, never a region-wide
    employment total under an occupation's name.
    """
    dims = tuple(d for d in (dimensions or ()) if d != "period")
    frames = []
    for tid, col in _HISTORY_TARGETS:
        if all(d in ENGINE_TARGETS[tid].keys for d in dims):
            frames.append(history(tid, dims).rename(columns={"year": "period", "value": col}))
    if not frames:
        return pd.DataFrame(columns=[*dims, "period"])
    out = frames[0]
    for extra in frames[1:]:
        out = out.merge(extra, on=[*dims, "period"], how="outer")
    return out.sort_values([*dims, "period"]).reset_index(drop=True)


def absorption(horizon: int = 3) -> tuple[pd.DataFrame, str]:
    return forecast_absorption(horizon=horizon), ABSORPTION_CAVEAT


_SHARE_OF = {
    "formal_wage_employment": "share_formal",
    "informal_employment": "share_informal",
    "self_employment": "share_self_employment",
    "underemployment": "share_underemployment",
}
ABSORPTION_SHARES_METHOD = (
    "Population-weighted: each share is the national count of that employment "
    "type divided by the national total of the four types, not an average of "
    "region x sector shares."
)


def _with_shares(df: pd.DataFrame) -> pd.DataFrame:
    """Counts in people plus the share each type holds of their sum."""
    out = df.copy()
    cols = [c for c in ABSORPTION_COUNTS if c in out.columns]
    total = out[cols].sum(axis=1)
    out["total_employment"] = total.round(0)
    safe = total.where(total > 0, 1.0)
    for col in cols:
        out[_SHARE_OF[col]] = (out[col] / safe).round(4)
    return out


@ttl_cache
def absorption_summary(horizon: int = 3) -> dict:
    """National counts of formal wage, informal, self-employment and
    underemployment per year (observed 2016-2026 plus the forecast periods),
    and the same four counts by region for the latest observed year.

    The reviewer asked for real numbers for each type of employment, not only
    shares. Shares here are population-weighted (see ABSORPTION_SHARES_METHOD).
    """
    hist = c3_formal_informal.frame()
    counts = [c for c in ABSORPTION_COUNTS if c in hist.columns]
    if hist.empty or not counts:
        return {"latest_year": None, "national": [], "by_region": [], "shares_method": ABSORPTION_SHARES_METHOD}
    latest = int(hist["year"].max())
    national = hist.groupby("year", as_index=False)[counts].sum().rename(columns={"year": "period"})
    national["kind"] = "actual"
    fc = forecast_absorption(horizon=horizon)
    if not fc.empty and "period" in fc.columns:
        fc_nat = fc.groupby("period", as_index=False)[counts].sum().round(0)
        fc_nat = fc_nat[fc_nat["period"] > latest]
        fc_nat["kind"] = "forecast"
        national = pd.concat([national, fc_nat], ignore_index=True)
    national = _with_shares(national).sort_values("period")
    national["period"] = national["period"].astype(int)
    by_region = hist[hist["year"] == latest].groupby("region", as_index=False)[counts].sum()
    by_region = _with_shares(by_region).sort_values("total_employment", ascending=False)
    return {
        "latest_year": latest,
        "national": as_records(national),
        "by_region": as_records(by_region),
        "shares_method": ABSORPTION_SHARES_METHOD,
    }


def skills(horizon: int = 3) -> pd.DataFrame:
    return skills_shortage(horizon=horizon)


HIRING_DEFINITIONS = {
    "public_sector_hiring": "civil-service hiring plan + mega-project staffing demand",
    "private_sector_hiring": (
        "jobs created in agriculture, construction, finance, ICT and manufacturing "
        "plus 30% of health and education job creation (private providers); a simulated estimate"
    ),
    "combined_hiring": "public_sector_hiring + private_sector_hiring",
}
_HIRING_COLS = ("public_sector_hiring", "private_sector_hiring", "combined_hiring")


def public_pipeline() -> pd.DataFrame:
    df = c6_public.frame().sort_values(["region", "year"])
    df["freeze"] = df.get("hiring_policy_state", "").astype(str).eq("freeze")
    if "public_sector_hiring" not in df.columns:
        df["public_sector_hiring"] = (
            df.get("civil_service_hiring_plan", 0).fillna(0) + df.get("megaproject_staffing_demand", 0).fillna(0)
        )
    if "private_sector_hiring" in df.columns:
        df["combined_hiring"] = df["public_sector_hiring"].fillna(0) + df["private_sector_hiring"].fillna(0)
    return df


def _private_share(df: pd.DataFrame) -> pd.Series:
    combined = df["combined_hiring"].where(df["combined_hiring"] > 0, 1.0)
    return (df["private_sector_hiring"] / combined * 100).round(1)


@ttl_cache
def public_hiring_summary() -> dict:
    """Public, private and combined hiring per year (national) and per region
    for the latest year. Private-sector hiring is the December 2026 review
    estimate; the rule is quoted in estimate_note."""
    df = public_pipeline()
    empty = {
        "latest_year": None, "national": [], "by_region": [],
        "definitions": HIRING_DEFINITIONS, "estimate_note": review_estimate_note("private_hiring"),
    }
    if df.empty or "combined_hiring" not in df.columns:
        return empty
    agg = {c: "sum" for c in _HIRING_COLS}
    for extra in ("civil_service_hiring_plan", "megaproject_staffing_demand"):
        if extra in df.columns:
            agg[extra] = "sum"
    national = df.groupby("year", as_index=False).agg({**agg, "freeze": "any"})
    national["private_share_pct"] = _private_share(national)
    latest = int(df["year"].max())
    keep = ["region", *agg, "hiring_policy_state", "freeze"]
    by_region = df[df["year"] == latest][[c for c in keep if c in df.columns]].copy()
    by_region["private_share_pct"] = _private_share(by_region)
    by_region = by_region.sort_values("combined_hiring", ascending=False)
    return {
        **empty,
        "latest_year": latest,
        "national": as_records(national.sort_values("year")),
        "by_region": as_records(by_region),
    }


def fdi_pipeline() -> pd.DataFrame:
    fdi = c7_fdi.frame()
    openings = park_openings()
    if openings.empty:
        fdi["opening_year"] = False
        return fdi
    mark = openings[["region", "year", "industrial_park"]].assign(opening_year=True)
    out = fdi.merge(mark, on=["region", "year", "industrial_park"], how="left")
    out["opening_year"] = out["opening_year"].fillna(False).astype(bool)
    return out


@ttl_cache
def fdi_region_summary() -> dict:
    """Expected employment by region for the latest year, with the parks that
    make it up, so the page can print values rather than a shaded picture."""
    fdi = c7_fdi.frame()
    if fdi.empty or "expected_employment" not in fdi.columns:
        return {"latest_year": None, "by_region": [], "total_expected_employment": 0}
    latest = int(fdi["year"].max())
    now = fdi[fdi["year"] == latest]
    total = float(now["expected_employment"].sum()) or 1.0
    rows = []
    for region, grp in now.groupby("region"):
        jobs = float(grp["expected_employment"].sum())
        rows.append({
            "region": str(region),
            "expected_employment": int(round(jobs)),
            "share_pct": round(jobs / total * 100, 1),
            "park_count": int(grp["industrial_park"].nunique()),
            "parks": sorted(str(p) for p in grp["industrial_park"].dropna().unique()),
            "fdi_inflow_usd": int(grp["fdi_inflow_usd"].sum()) if "fdi_inflow_usd" in grp.columns else None,
        })
    rows.sort(key=lambda r: (-r["expected_employment"], r["region"]))
    return {"latest_year": latest, "by_region": rows, "total_expected_employment": int(round(total))}


_MIGRATION_SECTOR_COLS = ("skilled_emigration_count", "returnee_employment_count", "returnee_investment_etb")


def _pct(part: pd.Series, total: float) -> pd.Series:
    return (part / (total or 1.0) * 100).round(1)


@ttl_cache
def migration_by_sector() -> dict:
    """Sector split of skilled emigration and of returnee employment and
    investment (table migration_sector, a December 2026 review estimate).

    emigration / returnees: latest year, sorted largest first, with shares.
    series: every year x sector, for a trend view.
    top_sector_by_region: the sector that loses the most skilled workers in
    each region (latest year).
    """
    try:
        ms = ds.ethiopia("migration_sector")
    except FileNotFoundError:
        return {"available": False, "reason": "No migration_sector table on the request path."}
    if ms.empty or any(c not in ms.columns for c in _MIGRATION_SECTOR_COLS):
        return {"available": False, "reason": "migration_sector is empty or lacks the sector columns."}
    latest = int(ms["year"].max())
    now = ms[ms["year"] == latest]
    emi = now.groupby("sector", as_index=False)["skilled_emigration_count"].sum()
    emi["share_pct"] = _pct(emi["skilled_emigration_count"], float(emi["skilled_emigration_count"].sum()))
    emi = emi.sort_values(["skilled_emigration_count", "sector"], ascending=[False, True])
    ret = now.groupby("sector", as_index=False)[["returnee_employment_count", "returnee_investment_etb"]].sum()
    ret["share_pct"] = _pct(ret["returnee_employment_count"], float(ret["returnee_employment_count"].sum()))
    ret["investment_share_pct"] = _pct(ret["returnee_investment_etb"], float(ret["returnee_investment_etb"].sum()))
    ret = ret.sort_values(["returnee_employment_count", "sector"], ascending=[False, True])
    series = (
        ms.groupby(["year", "sector"], as_index=False)[list(_MIGRATION_SECTOR_COLS)]
        .sum().sort_values(["year", "sector"])
    )
    top: dict[str, dict] = {}
    for region, grp in now.groupby("region"):
        total = float(grp["skilled_emigration_count"].sum())
        best = grp.sort_values(["skilled_emigration_count", "sector"], ascending=[False, True]).iloc[0]
        top[str(region)] = {
            "sector": str(best["sector"]),
            "skilled_emigration_count": int(best["skilled_emigration_count"]),
            "share_pct": round(float(best["skilled_emigration_count"]) / (total or 1.0) * 100, 1),
        }
    return {
        "available": True,
        "year": latest,
        "emigration": as_records(emi),
        "returnees": as_records(ret),
        "series": as_records(series),
        "top_sector_by_region": top,
        "estimate_note": review_estimate_note("migration_by_sector"),
    }


def migration() -> dict:
    demo = c9_demographics.frame()
    if demo.empty:
        return {"available": False, "reason": "No migration series in the current Ethiopia tables.", "rows": []}
    latest = int(demo["year"].max())
    now = demo[demo["year"] == latest].copy()
    by_sector = migration_by_sector()
    top = by_sector.get("top_sector_by_region") or {}
    if top and by_sector.get("year") == latest:
        now["largest_brain_drain_sector"] = now["region"].map(lambda r: top.get(str(r), {}).get("sector"))
        now["largest_brain_drain_count"] = now["region"].map(lambda r: top.get(str(r), {}).get("skilled_emigration_count"))
        now["largest_brain_drain_share_pct"] = now["region"].map(lambda r: top.get(str(r), {}).get("share_pct"))
    return {
        "available": True,
        "as_of": latest,
        "rows": as_records(now),
        "series": as_records(demo.sort_values(["region", "year"])),
        "by_sector": by_sector,
        "note": "Where a ministry file is missing, this degrades to available=false rather than inventing coverage.",
    }


def occupation(code: str) -> dict:
    vac = c4_vacancies.frame()
    if vac.empty:
        raise ValueError(f"Unknown occupation '{code}'")
    titles = set(vac["occupation"].astype(str))
    match = code
    if code not in titles:
        # Allow an ETH-### code from the jobs compat frame.
        try:
            from services._datasets import jobs
        except ImportError:
            from backend.services._datasets import jobs
        j = jobs()
        hit = j[j["soc_code"].astype(str) == code]
        if hit.empty:
            hit = j[j["job_title"].str.lower() == code.lower()]
        if hit.empty:
            raise ValueError(f"Unknown occupation '{code}'")
        match = str(hit["job_title"].iloc[0])
    sub = vac[vac["occupation"] == match]
    fc = forecast_vacancies(horizon=3)
    occ_fc = fc[fc["occupation"] == match] if "occupation" in fc.columns else fc.iloc[0:0]
    latest = int(sub["year"].max())
    last = sub[sub["year"] == latest]
    return {
        "code": code,
        "occupation": match,
        "sector": last["sector"].iloc[0] if "sector" in last.columns and len(last) else None,
        "field": last["field"].iloc[0] if "field" in last.columns and len(last) else None,
        "history": as_records(sub.sort_values("year")),
        "forecast": as_records(occ_fc),
    }
