"""
Admin ops and governance — platform health, pipeline, quality, audit, scenarios.

W.ADM.01 wraps /health; W.ADM.02 lists every registry source_table; W.ADM.06
scans Ethiopia parquets. Audit-log GET is searchable and is itself not logged.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import desc

from services._cache import ttl_cache
from services._validate import ETHIOPIA, validate_ethiopia

try:
    import spec_registry as S
except ImportError:
    from backend import spec_registry as S

_STARTED = time.time()

# widgets.yaml feed_families. Every registry table is tagged once.
_FEED_FAMILY = {
    "enrollment_history": "education",
    "admissions_funnel": "education",
    "exam_placement": "education",
    "demographics": "education",
    "cohort_progression": "education",
    "graduate_outcomes": "education",
    "labour_history": "labor",
    "sector_output": "labor",
    "formal_informal": "labor",
    "vacancies": "labor",
    "skills_demand": "labor",
    "labour_demographics": "labor",
    "capacity_quota": "policy",
    "public_hiring": "policy",
    "shocks_seasonality": "policy",
    "finance_support": "policy",
    "fdi_industrial": "investment",
    "macro_financial": "investment",
    "institution_capacity": "investment",
    "macro_regional": "investment",
}

_SCENARIO_STATUSES = ("draft", "submitted", "approved", "rejected", "archived")


def _iso_mtime(path: Path) -> str | None:
    if not path.exists():
        return None
    return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat()


def _uptime() -> dict:
    seconds = int(time.time() - _STARTED)
    hours, rem = divmod(seconds, 3600)
    minutes, secs = divmod(rem, 60)
    return {
        "uptime_seconds": seconds,
        "uptime": f"{hours}h {minutes}m {secs}s",
        "started_at": datetime.fromtimestamp(_STARTED, tz=timezone.utc).isoformat(),
    }


def platform_health() -> dict:
    """W.ADM.01 — wrap /health with user counts and process uptime."""
    from db.database import SessionLocal
    from models.user import User
    from services import ml_service
    from services.auth_service import ALL_ROLES

    from services.feature_flags import LEGACY_US_MODELS

    # With the leftover US artefacts switched off there is nothing to load;
    # reporting "0/5 loaded" would read as an outage that is not happening.
    # The models in use are the Ethiopia models (fitted from the tables, kept in
    # memory). The leftover US artefacts only count when they are switched on.
    from services.model_registry import registry
    reg = registry()
    models = {m["name"]: m["status"] == "loaded" for m in reg["models"]}
    if LEGACY_US_MODELS:
        models.update(ml_service.loaded_status())
    loaded = sum(1 for v in models.values() if v)
    session = SessionLocal()
    try:
        rows = session.query(User).all()
    finally:
        session.close()
    by_role = {role: 0 for role in ALL_ROLES}
    active = 0
    for row in rows:
        by_role[row.role] = by_role.get(row.role, 0) + 1
        if row.is_active:
            active += 1
    # Warming models answer on the next request; only a missing legacy artefact degrades the API.
    legacy = ml_service.loaded_status() if LEGACY_US_MODELS else {}
    api_status = "ok" if all(legacy.values()) else "degraded"
    return {
        "api_status": api_status,
        "status": api_status,
        "models": models,
        "models_loaded": loaded,
        "models_total": len(models),
        "model_registry": reg["models"],
        "legacy_us_models": LEGACY_US_MODELS,
        "users": {
            "total": len(rows),
            "active": active,
            "by_role": by_role,
        },
        **_uptime(),
        "tier": "simulated",
    }


@ttl_cache
def pipeline_status() -> dict:
    """W.ADM.02 — status list of all 20 source_tables."""
    validate_errors = validate_ethiopia()
    errors_by_table: dict[str, list[str]] = {}
    for err in validate_errors:
        table = err.split(":", 1)[0].strip()
        errors_by_table.setdefault(table, []).append(err)

    feeds = []
    for table, cats in sorted(S.source_tables().items()):
        parquet = ETHIOPIA / f"{table}.parquet"
        csv = ETHIOPIA / f"{table}.csv"
        path = parquet if parquet.exists() else csv if csv.exists() else None
        family = _FEED_FAMILY.get(table, "education")
        feed = {
            "source_table": table,
            "family": family,
            "categories": cats,
            "exists": path is not None,
            "rows": 0,
            "year_min": None,
            "year_max": None,
            "last_sync": _iso_mtime(path) if path else None,
            "freshness": "missing",
            "status": "error",
            "status_label": "error",
            "errors": list(errors_by_table.get(table) or []),
            "tier": "simulated",
        }
        if path is not None:
            try:
                import pandas as pd
                df = pd.read_parquet(path) if path.suffix == ".parquet" else pd.read_csv(path)
                feed["rows"] = int(len(df))
                # Tier comes from the file itself, so an ingested official
                # table shows as official (scripts/ingest_official.py).
                if "provenance" in df.columns and len(df):
                    tiers = set(df["provenance"].dropna().astype(str))
                    feed["tier"] = tiers.pop() if len(tiers) == 1 else "mixed"
                for col in ("source", "vintage"):
                    if col in df.columns and len(df) and df[col].notna().any():
                        feed[col] = str(df[col].dropna().iloc[0])
                if "year" in df.columns and len(df):
                    feed["year_min"] = int(df["year"].min())
                    feed["year_max"] = int(df["year"].max())
                    feed["freshness"] = "current" if feed["year_max"] >= 2026 else "stale"
            except Exception as exc:
                feed["errors"].append(f"{table}: read failed ({exc.__class__.__name__})")
            if feed["errors"]:
                feed["status"] = "warning"
                feed["status_label"] = "warning"
            else:
                feed["status"] = "ok"
                feed["status_label"] = "ok"
        feeds.append(feed)

    families = sorted({f["family"] for f in feeds})
    tiers = {f["tier"] for f in feeds}
    return {
        "n": len(feeds),
        "feeds": feeds,
        "families": families,
        "tier": tiers.pop() if len(tiers) == 1 else "mixed",
        "official_tables": sorted(f["source_table"] for f in feeds if f["tier"] == "official"),
        "bad_data_policy": BAD_DATA_POLICY,
    }


# Columns whose absence breaks a join or a model input: keys, and the figures
# the forecasts and dashboards are built on.
CRITICAL_COLUMNS = {
    "year", "institution", "campus", "region", "program", "field", "sector", "occupation",
    "program_enrollment_count", "students_on_roll_count", "applications_count",
    "approved_intake_quota", "available_seats", "exam_candidates_count", "exam_pass_rate_pct",
    "vacancy_count", "employment_level", "skill_shortage_index", "graduate_employment_rate_pct",
}


def _expected_missing(col: str) -> bool:
    """Lags, rolling means and growth rates are empty at the start of every
    series by construction (there is no earlier year), so a gap there is
    expected, not a defect."""
    return any(t in col for t in ("lag_", "rolling_", "growth_rate", "_change", "trend_pct"))


def missing_by_kind(df) -> dict:
    out = {"critical": {}, "non_critical": {}, "expected": {}}
    for col, n in df.isna().sum().items():
        n = int(n)
        if not n:
            continue
        kind = "critical" if col in CRITICAL_COLUMNS else "expected" if _expected_missing(col) else "non_critical"
        out[kind][col] = n
    return out


BAD_DATA_POLICY = [
    {"stage": "A new file is submitted", "handling": "Held back (dry run)",
     "detail": "Every official file is first checked without writing anything: required columns, known "
               "universities, regions, fields and departments, whole-number years, no duplicate rows, value "
               "ranges, and the cross-table consistency rules."},
    {"stage": "A blocking problem is found", "handling": "Rejected, nothing written",
     "detail": "A missing column, an unknown key, a duplicate, an out-of-range value or a failed critical or "
               "high consistency rule stops the import. The table in use stays as it was; the reasons are "
               "listed for the data owner to fix and resubmit."},
    {"stage": "Only warnings are found", "handling": "Accepted and flagged",
     "detail": "Moderate or low consistency rules that fail are listed in the import report and on Data "
               "quality, so the figure can be checked against its source."},
    {"stage": "The file is applied", "handling": "Backed up, logged, models re-tested",
     "detail": "The previous table is copied to a dated backup (one step to roll back), the import is logged "
               "with its source and vintage, and the forecast backtest re-runs so the next forecast uses the "
               "new figures only if they pass."},
    {"stage": "Missing values in a table in use", "handling": "Classified, not silently filled",
     "detail": "Critical gaps (keys and model inputs) are raised as critical alerts; gaps in descriptive "
               "columns as non-critical; lags at the start of a series as expected."},
]


@ttl_cache
def data_quality() -> dict:
    """W.ADM.06 — alert list: missing, duplicates, outliers, inconsistent."""
    import pandas as pd

    alerts: list[dict] = []
    missing_summary: list[dict] = []
    contract: dict[str, list[str]] = {}
    for err in validate_ethiopia():
        contract.setdefault(err.split(":", 1)[0].strip(), []).append(err)

    for table in sorted(S.source_tables()):
        parquet = ETHIOPIA / f"{table}.parquet"
        csv = ETHIOPIA / f"{table}.csv"
        path = parquet if parquet.exists() else csv if csv.exists() else None
        if path is None:
            alerts.append(_alert("critical", table, "inconsistent_records", f"{table}: file missing", 1))
            continue
        try:
            df = pd.read_parquet(path) if path.suffix == ".parquet" else pd.read_csv(path)
        except Exception as exc:
            alerts.append(_alert(
                "critical", table, "inconsistent_records",
                f"{table}: could not read ({exc.__class__.__name__})", 1,
            ))
            continue

        kinds = missing_by_kind(df)
        missing_summary.append({"table": table, **{k: sum(v.values()) for k, v in kinds.items()},
                                "columns": kinds})
        for kind, severity, label in (("critical", "critical", "critical missing values"),
                                      ("non_critical", "moderate", "non-critical missing values"),
                                      ("expected", "low", "expected gaps (lags at the start of a series)")):
            cols = kinds[kind]
            if cols:
                n = sum(cols.values())
                top = ", ".join(f"{c} ({v})" for c, v in sorted(cols.items(), key=lambda t: -t[1])[:3])
                alerts.append(_alert(severity, table, "missing_values", f"{table}: {n} {label} — {top}", n))

        dupes = int(df.duplicated().sum())
        if dupes:
            alerts.append(_alert(
                "high", table, "duplicates",
                f"{table}: {dupes} duplicate rows",
                dupes,
            ))

        outlier_n = _iqr_outliers(df)
        if outlier_n:
            alerts.append(_alert(
                "moderate", table, "outliers",
                f"{table}: {outlier_n} numeric IQR outliers",
                outlier_n,
            ))

        # Contract errors include tier problems: an official row without a
        # source, or a tier other than simulated / official / derived. A table
        # that is correctly official is not an alert.
        for msg in contract.get(table) or []:
            alerts.append(_alert("high", table, "inconsistent_records", msg, 1))

    # Cross-table consistency rules (ml/consistency.py): the checks an
    # official file must also pass, e.g. funnel order and true lag columns.
    try:
        from ml.consistency import run_rules
        for r in run_rules():
            if r["status"] == "fail":
                alerts.append(_alert(
                    r["severity"], r["table"], "inconsistent_records",
                    f"{r['table']}: {r['rule']} — {r['description']} ({r['violations']} row(s))",
                    r["violations"],
                ))
            elif r["status"] == "missing table":
                alerts.append(_alert("moderate", r["table"], "inconsistent_records",
                                     f"{r['table']}: {r['rule']} could not run (table missing)", 1))
    except Exception as exc:
        alerts.append(_alert("moderate", "consistency", "inconsistent_records",
                             f"consistency rules failed to run ({exc.__class__.__name__})", 1))

    severity_rank = {"critical": 0, "high": 1, "moderate": 2, "low": 3}
    alerts.sort(key=lambda a: (severity_rank.get(a["severity"], 9), a["table"]))
    return {
        "n": len(alerts),
        "alerts": alerts,
        "checks": ["missing_values", "duplicates", "outliers", "inconsistent_records"],
        "missing_by_kind": missing_summary,
        "consistency_rules": _consistency_summary(),
        "calibration": _calibration_summary(),
        "tier": "simulated",
    }


def _calibration_summary() -> dict:
    """How the simulated tables are anchored: figures in calibration.yaml by
    confidence tier, and the gaps the research could not fill."""
    import yaml
    path = ETHIOPIA / "reference" / "calibration.yaml"
    try:
        doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {"available": False, "reason": exc.__class__.__name__}
    tiers: dict[str, int] = {}

    def walk(node):
        if isinstance(node, dict):
            conf = node.get("confidence")
            if isinstance(conf, str):
                tiers[conf] = tiers.get(conf, 0) + 1
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk({k: v for k, v in doc.items() if k != "gaps"})
    order = ["official", "reputable", "news", "estimate"]
    return {
        "available": True,
        "file": "data/ethiopia/reference/calibration.yaml",
        "sections": [k for k in doc if k != "gaps"],
        "tiers": [{"tier": t, "count": tiers.get(t, 0)} for t in order],
        "gaps": list(doc.get("gaps") or []),
    }


def _consistency_summary() -> list[dict]:
    try:
        from ml.consistency import run_rules
        return run_rules()
    except Exception:
        return []


def _alert(severity: str, table: str, check: str, message: str, count: int) -> dict:
    return {
        "severity": severity,
        "severity_label": severity,
        "table": table,
        "check": check,
        "message": message,
        "count": int(count),
    }


def _iqr_outliers(df) -> int:
    numeric = df.select_dtypes(include="number")
    if numeric.empty:
        return 0
    total = 0
    for col in numeric.columns:
        if col in {"year"}:
            continue
        series = numeric[col].dropna()
        if len(series) < 12:
            continue
        q1, q3 = series.quantile(0.25), series.quantile(0.75)
        iqr = q3 - q1
        if iqr <= 0:
            continue
        total += int(((series < q1 - 1.5 * iqr) | (series > q3 + 1.5 * iqr)).sum())
    return total


def list_audit_log(
    *,
    actor: str | None = None,
    action: str | None = None,
    resource: str | None = None,
    since: str | None = None,
    until: str | None = None,
    limit: int = 500,
) -> dict:
    """W.ADM.08 data. Newest first. This read is not itself written to the log."""
    from db.database import SessionLocal
    from models.governance import AuditLog

    session = SessionLocal()
    try:
        q = session.query(AuditLog)
        # Filters are substring matches. % and _ in the input are matched
        # literally, so ?actor=% no longer returns every row (audit S16).
        if actor:
            q = q.filter(AuditLog.actor.ilike(_contains(actor), escape="\\"))
        if action:
            q = q.filter(AuditLog.action.ilike(_contains(action), escape="\\"))
        if resource:
            q = q.filter(AuditLog.resource.ilike(_contains(resource), escape="\\"))
        if since:
            q = q.filter(AuditLog.created_at >= _parse_dt(since))
        if until:
            q = q.filter(AuditLog.created_at <= _parse_dt(until))
        total = q.count()
        rows = q.order_by(desc(AuditLog.created_at)).limit(max(1, min(int(limit), 1000))).all()
        return {
            "n": len(rows),
            "total": total,
            "retention_days": AUDIT_RETENTION_DAYS,
            "rows": [_audit_row(r) for r in rows],
        }
    finally:
        session.close()


def _contains(value: str) -> str:
    v = value.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{v}%"


# ── Retention (plan item 3.7) ─────────────────────────────────────────────────
# Audit rows older than AUDIT_RETENTION_DAYS are deleted by a daily job and on
# demand by an administrator. The purge is itself written to the log, so the
# record of what was removed survives the removal. Minimum 30 days, so a
# mistyped value cannot wipe recent accountability.
AUDIT_RETENTION_DAYS = max(30, int(os.getenv("AUDIT_RETENTION_DAYS") or 365))


# Draft and rejected scenarios are working notes; approved, submitted and
# archived ones are part of the governance record and are never purged.
SCENARIO_RETENTION_DAYS = max(30, int(os.getenv("SCENARIO_RETENTION_DAYS") or 180))
_PURGEABLE_SCENARIO_STATUSES = ("draft", "rejected")


def purge_scenarios(retention_days: int | None = None, actor: dict | None = None) -> dict:
    from db.database import SessionLocal
    from models.governance import Scenario
    from services.auth_service import log_audit

    days = max(30, int(retention_days or SCENARIO_RETENTION_DAYS))
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    session = SessionLocal()
    try:
        deleted = (
            session.query(Scenario)
            .filter(Scenario.created_at < cutoff,
                    Scenario.status.in_(_PURGEABLE_SCENARIO_STATUSES))
            .delete(synchronize_session=False)
        )
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
    log_audit(actor or {"username": "system", "role": "SYSTEM"}, "scenario_retention",
              "scenarios", {"deleted": int(deleted), "cutoff": cutoff.isoformat(),
                            "statuses": list(_PURGEABLE_SCENARIO_STATUSES), "retention_days": days})
    return {"deleted": int(deleted), "cutoff": cutoff.isoformat(), "retention_days": days}


def purge_audit_log(retention_days: int | None = None, actor: dict | None = None) -> dict:
    from db.database import SessionLocal
    from models.governance import AuditLog
    from services.auth_service import log_audit

    days = max(30, int(retention_days or AUDIT_RETENTION_DAYS))
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    session = SessionLocal()
    try:
        deleted = (
            session.query(AuditLog)
            .filter(AuditLog.created_at < cutoff)
            .delete(synchronize_session=False)
        )
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
    log_audit(actor or {"username": "system", "role": "SYSTEM"}, "audit_retention",
              "audit_log", {"deleted": int(deleted), "cutoff": cutoff.isoformat(),
                            "retention_days": days})
    return {"deleted": int(deleted), "cutoff": cutoff.isoformat(), "retention_days": days}


def _parse_dt(value: str):
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        return datetime.fromisoformat(text)
    except ValueError as exc:
        raise ValueError(f"invalid timestamp {value!r}") from exc


def _audit_row(row) -> dict:
    return {
        "id": row.id,
        "actor": row.actor,
        "role": row.role,
        "action": row.action,
        "resource": row.resource,
        "payload": row.payload or {},
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def list_scenarios() -> dict:
    from db.database import SessionLocal
    from models.governance import Scenario

    session = SessionLocal()
    try:
        rows = session.query(Scenario).order_by(desc(Scenario.created_at)).all()
        return {"n": len(rows), "rows": [_scenario_row(r) for r in rows]}
    finally:
        session.close()


def patch_scenario(scenario_id: int, *, status: str, actor: dict) -> dict:
    from fastapi import HTTPException
    from db.database import SessionLocal
    from models.governance import Scenario
    from services.auth_service import log_audit

    if status not in _SCENARIO_STATUSES:
        raise HTTPException(status_code=422, detail=f"status must be one of {_SCENARIO_STATUSES}")

    session = SessionLocal()
    try:
        row = session.query(Scenario).filter(Scenario.id == scenario_id).first()
        if row is None:
            raise HTTPException(status_code=404, detail="scenario not found")
        assumptions = dict(row.assumptions or {})
        assumptions["official_forecast"] = False
        nested = dict(assumptions.get("assumptions") or {})
        nested["official_forecast"] = False
        assumptions["assumptions"] = nested
        row.assumptions = assumptions
        row.status = status
        session.commit()
        session.refresh(row)
        out = _scenario_row(row)
        log_audit(actor, "scenario_action", f"scenario:{row.id}", {
            "status": status,
            "official_forecast": False,
        })
        return out
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def _scenario_row(row) -> dict:
    assumptions = dict(row.assumptions or {})
    return {
        "id": row.id,
        "name": row.name,
        "owner": row.owner,
        "assumptions": assumptions,
        "status": row.status,
        "approval_status": row.status,
        "official_forecast": False,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }
