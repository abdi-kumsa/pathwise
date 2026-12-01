"""
Admin management dashboard — one payload with everything the admin home page
charts: students, intake and applications, fields, universities, regions,
graduates against labour demand, the exam pipeline, model status and platform
usage.

Built for a non-technical audience (Dr. Endris presents the project from the
admin account). Every figure comes from the calibrated simulated tables or the
models that already serve the role dashboards; nothing is computed only here.

Breakdown is by field (8 MoE fields) or by department (19 programmes), the
`group` argument; the labour side (jobs, gap) stays by field because job
openings are classified by field, not department.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd

from services import _datasets as ds
from services._cache import ttl_cache

GROUPS = {"field": ("field_of_study", "Field"), "department": ("program_name", "Department")}
GROUP = GROUPS["field"][0]
YEAR_MIN, YEAR_MAX = ds.YEAR_MIN, ds.YEAR_MAX


def _filtered(year: int | None, region: str | None, institution: str | None, field: str | None) -> pd.DataFrame:
    e = ds.enrollment()
    if region:
        e = e[e["institution_state"] == region]
    if institution:
        e = e[e["institution_name"] == institution]
    if field:
        e = e[e[GROUP] == field]
    return e


def _roll(e: pd.DataFrame) -> str:
    return "students_on_roll_count" if "students_on_roll_count" in e.columns else "enrollment_count"


def _round(v, nd=1):
    return None if v is None or pd.isna(v) else round(float(v), nd)


@ttl_cache
def dashboard(year: int | None = None, region: str | None = None,
              institution: str | None = None, field: str | None = None,
              group: str = "field") -> dict:
    year = int(year or YEAR_MAX)
    gcol, glabel = GROUPS.get(group, GROUPS["field"])
    base = ds.enrollment()
    e = _filtered(year, region, institution, field)
    roll = _roll(e)
    now = e[e["year"] == year]
    prev = e[e["year"] == year - 1]

    outcomes = ds.ethiopia("graduate_outcomes")
    o = outcomes[outcomes["year"] == year]
    if region:
        o = o[o["region"] == region]
    if institution:
        o = o[o["institution"] == institution]
    if field:
        o = o[o["field"] == field]

    students = float(now[roll].sum())
    intake = float(now["enrollment_count"].sum())
    apps = float(now["applications_count"].sum())
    prev_students = float(prev[roll].sum()) if not prev.empty else None

    # ── by field (donut) and by university (bars) ────────────────────────────
    okey = "field" if gcol == "field_of_study" else "program"
    earnings = o.groupby(okey)["median_earnings_etb"].median() if not o.empty else pd.Series(dtype=float)
    by_field = []
    total = students or 1.0
    for f, g in now.groupby(gcol):
        by_field.append({
            "field": f,
            "parent_field": g["field_of_study"].iloc[0],
            "students": int(g[roll].sum()),
            "intake": int(g["enrollment_count"].sum()),
            "applications": int(g["applications_count"].sum()),
            "share_pct": round(float(g[roll].sum()) / total * 100, 1),
            "employment_rate_pct": _round(g["employment_rate_6mo_pct"].mean()),
            "median_earnings_etb_month": _round(float(earnings.get(f)) / 12, 0) if f in earnings.index else None,
            "applicants_per_place": _round(float(g["applications_count"].sum()) / max(float(g["enrollment_count"].sum()), 1)),
        })
    by_field.sort(key=lambda r: -r["students"])

    by_inst = []
    for name, g in now.groupby("institution_name"):
        by_inst.append({
            "institution": name,
            "type": g["institution_type"].iloc[0],
            "region": g["institution_state"].iloc[0],
            "students": int(g[roll].sum()),
            "intake": int(g["enrollment_count"].sum()),
            "programmes": int(g["program_name"].nunique()),
        })
    by_inst.sort(key=lambda r: -r["students"])

    # ── over time, with the Model 1 forecast continuing it ───────────────────
    trend = []
    for y, g in e.groupby("year"):
        trend.append({"year": int(y), "students": int(g[roll].sum()),
                      "intake": int(g["enrollment_count"].sum()),
                      "applications": int(g["applications_count"].sum())})
    forecast = _forecast(region, institution, field)

    # ── graduates vs labour demand (Model 3) and regions ─────────────────────
    gap = _gap(field)
    regions = _regions(region)

    # ── exam pipeline for the year ───────────────────────────────────────────
    exam = _exam(year, field)

    return {
        "filters": {"year": year, "region": region, "institution": institution, "field": field, "group": group},
        "options": {
            "years": list(range(YEAR_MIN, YEAR_MAX + 1)),
            "regions": sorted(base["institution_state"].dropna().unique().tolist()),
            "institutions": sorted(base["institution_name"].dropna().unique().tolist()),
            "fields": sorted(base[GROUP].dropna().unique().tolist()),
            "group_label": glabel,
            "groups": [{"id": k, "label": v[1]} for k, v in GROUPS.items()],
        },
        "tiles": {
            "students_on_roll": int(students),
            "students_change_pct": _round((students - prev_students) / prev_students * 100) if prev_students else None,
            "first_year_intake": int(intake),
            "applications": int(apps),
            "applicants_per_place": _round(apps / intake) if intake else None,
            "graduate_employment_pct": _round(o["graduate_employment_rate_pct"].mean()) if not o.empty else None,
            "institutions": int(now["institution_name"].nunique()),
            "programmes": int(now["program_name"].nunique()),
            "expected_graduates_next_year": int(sum(r["expected_graduates"] for r in gap)) if gap else None,
            "labour_demand_next_year": int(sum(r["labour_demand"] for r in gap)) if gap else None,
        },
        "by_field": by_field,
        "by_institution": by_inst,
        "trend": trend,
        "forecast": forecast,
        "gap_by_field": gap,
        "regions": regions,
        "exam": exam,
        "provenance": ds.DATASET_LABEL,
    }


def _forecast(region, institution, field) -> list[dict]:
    """Model 1 for the next three years: applications (Layer 1) and the
    constrained intake (Layer 2), with the 90% range on applications."""
    try:
        from services import constraint_service as m1
        c = m1.constrained_demand(horizon=3)
    except Exception:
        return []
    if c is None or c.empty:
        return []
    if region and "region" in c.columns:
        c = c[c["region"] == region]
    if institution and "institution" in c.columns:
        c = c[c["institution"] == institution]
    if field and "field" in c.columns:
        c = c[c["field"] == field]
    out = []
    for y, g in c.groupby("academic_year"):
        out.append({
            "year": int(y),
            "applications": int(g["unconstrained_demand"].sum()),
            "applications_low": int(g["interval_low"].sum()) if "interval_low" in g else None,
            "applications_high": int(g["interval_high"].sum()) if "interval_high" in g else None,
            "intake": int(g["constrained_enrollment"].sum()),
        })
    return out


def _gap(field) -> list[dict]:
    try:
        from services import alignment_service as m3
        df = m3.gap(horizon=1, group=("field", "period"))
    except Exception:
        return []
    if df is None or df.empty:
        return []
    if field:
        df = df[df["field"] == field]
    rows = []
    for r in df.itertuples(index=False):
        rows.append({
            "field": r.field,
            "expected_graduates": int(round(float(r.expected_graduates))),
            "labour_demand": int(round(float(r.labour_demand))),
            "status": r.status,
            "coverage_pct": _round(getattr(r, "coverage_pct", None)),
            "severity": int(r.severity) if getattr(r, "severity", None) is not None else None,
        })
    rows.sort(key=lambda r: -(r["labour_demand"] - r["expected_graduates"]))
    return rows


def regional_disruptions() -> dict:
    """Conflict, drought and trade-shock years per region (COVID is everywhere,
    so it is left out)."""
    from ml.features.model2 import c10_shocks
    s = c10_shocks.frame()
    if s.empty or "shock_type" not in s.columns:
        return {}
    out: dict[str, dict[str, list[int]]] = {}
    for r in s.itertuples(index=False):
        for kind in str(r.shock_type or "").split(","):
            if kind and kind != "covid":
                out.setdefault(r.region, {}).setdefault(kind, []).append(int(r.year))
    return {reg: {k: sorted(v) for k, v in kinds.items()} for reg, kinds in out.items()}


def _regions(region) -> list[dict]:
    try:
        from services import alignment_service as m3
        df = m3.regional_alignment(horizon=1)
    except Exception:
        return []
    if df is None or df.empty:
        return []
    latest = int(df["period"].max())
    df = df[df["period"] == latest]
    if region:
        df = df[df["region"] == region]
    shocks = regional_disruptions()
    rows = []
    for reg, g in df.groupby("region"):
        grads = float(g["expected_graduates"].sum())
        demand = float(g["labour_demand"].sum())
        enrol = float(g["enrollment"].sum()) if "enrollment" in g else 0.0
        if not grads and not enrol:
            status = "no modelled institution"
        elif not demand:
            status = "balanced"
        else:
            c = grads / demand
            status = "shortage" if c < 0.85 else "oversupply" if c > 1.15 else "balanced"
        rows.append({
            "region": reg, "intake": int(enrol), "expected_graduates": int(grads),
            "labour_demand": int(demand), "status": status,
            "disruption": shocks.get(reg, {}),
        })
    rows.sort(key=lambda r: -r["expected_graduates"])
    return rows


def _exam(year: int, field) -> dict:
    exam = ds.ethiopia("exam_placement")
    x = exam[exam["year"] == year]
    if field:
        x = x[x["field"] == field]
    if x.empty:
        return {}
    cand = float(x["exam_candidates_count"].sum())
    passed = float((x["exam_candidates_count"] * x["exam_pass_rate_pct"] / 100).sum())
    direct = float(x["placed_count"].sum())
    remedial = float(x["remedial_placed_count"].sum()) if "remedial_placed_count" in x else 0.0
    return {
        "year": year,
        "candidates": int(cand),
        "passed": int(passed),
        "pass_rate_pct": _round(passed / cand * 100) if cand else None,
        "direct_placed": int(direct),
        "remedial_placed": int(remedial),
        "placed_total": int(direct + remedial),
    }


def usage(days: int = 30) -> dict:
    """Sign-ins and page views by role, and activity per day, from the audit log."""
    from db.database import SessionLocal
    from models.governance import AuditLog
    from sqlalchemy import func

    since = datetime.now(timezone.utc) - timedelta(days=days)
    session = SessionLocal()
    try:
        by_role = (session.query(AuditLog.role, func.count(AuditLog.id))
                   .filter(AuditLog.created_at >= since, AuditLog.role != "SYSTEM")
                   .group_by(AuditLog.role).all())
        by_action = (session.query(AuditLog.action, func.count(AuditLog.id))
                     .filter(AuditLog.created_at >= since, AuditLog.role != "SYSTEM")
                     .group_by(AuditLog.action).all())
        day = func.date_trunc("day", AuditLog.created_at)
        daily = (session.query(day, func.count(AuditLog.id))
                 .filter(AuditLog.created_at >= since, AuditLog.role != "SYSTEM")
                 .group_by(day).order_by(day).all())
        actors = (session.query(func.count(func.distinct(AuditLog.actor)))
                  .filter(AuditLog.created_at >= since, AuditLog.role != "SYSTEM").scalar())
        # Per account: what each user did, and what they looked at most.
        per_user = (session.query(AuditLog.actor, AuditLog.role, AuditLog.action,
                                  func.count(AuditLog.id), func.max(AuditLog.created_at))
                    .filter(AuditLog.created_at >= since, AuditLog.role != "SYSTEM")
                    .group_by(AuditLog.actor, AuditLog.role, AuditLog.action).all())
        pages = (session.query(AuditLog.actor, AuditLog.resource, func.count(AuditLog.id))
                 .filter(AuditLog.created_at >= since, AuditLog.action == "page_view")
                 .group_by(AuditLog.actor, AuditLog.resource).all())
    finally:
        session.close()
    users: dict[str, dict] = {}
    for actor, role, action, n, last in per_user:
        u = users.setdefault(actor, {"user": actor, "role": role or "unknown", "sign_ins": 0, "page_views": 0,
                                     "queries": 0, "exports": 0, "events": 0, "last_active": None})
        u["events"] += int(n)
        if action == "login":
            u["sign_ins"] += int(n)
        elif action == "page_view":
            u["page_views"] += int(n)
        elif action in ("query", "institution_drilldown", "scenario_run"):
            u["queries"] += int(n)
        elif action == "report_export":
            u["exports"] += int(n)
        if last and (u["last_active"] is None or last.isoformat() > u["last_active"]):
            u["last_active"] = last.isoformat(timespec="minutes")
    top: dict[str, tuple[str, int]] = {}
    for actor, resource, n in pages:
        if resource and (actor not in top or n > top[actor][1]):
            top[actor] = (resource, int(n))
    for actor, u in users.items():
        u["top_page"] = top.get(actor, (None, 0))[0]
    actions = {a: int(n) for a, n in by_action}
    return {
        "days": days,
        "active_users": int(actors or 0),
        "sign_ins": actions.get("login", 0),
        "page_views": actions.get("page_view", 0),
        "events": int(sum(actions.values())),
        "by_role": [{"role": r or "unknown", "events": int(n)} for r, n in sorted(by_role, key=lambda t: -t[1])],
        "by_action": [{"action": a, "events": n} for a, n in sorted(actions.items(), key=lambda t: -t[1])][:8],
        "daily": _fill_days(since, {d.date(): int(n) for d, n in daily}),
        "by_user": sorted(users.values(), key=lambda u: -u["events"])[:25],
    }


def _fill_days(since: datetime, counts: dict) -> list[dict]:
    """One row per day, zero where nothing was logged, so the line does not skip quiet days."""
    out = []
    day = since.date()
    today = datetime.now(timezone.utc).date()
    while day <= today:
        out.append({"date": day.isoformat(), "events": counts.get(day, 0)})
        day += timedelta(days=1)
    return out
