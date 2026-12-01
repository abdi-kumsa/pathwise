"""
Student dashboard slices (Wave 5.1).

Identity comes from student_scope (JWT sub). These functions never look up
another student by name. Field-level figures are aggregates with a minimum
cell size; smaller cells are withheld.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

_ROOT = Path(__file__).resolve().parent.parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from services.auth_service import MIN_CELL_SIZE, cell_released

from ml.features.model1 import c9_finance
from ml.features.model2 import c4_vacancies, c6_public
from ml.model1.layer1_demand import forecast_unconstrained
from ml.model2.forecast import forecast_vacancies
from ml.model3.gap import eligibility_by_field, supply_demand_gap


def profile(user: dict) -> dict:
    field = user.get("field")
    elig_pct = None
    elig = eligibility_by_field()
    if field and not elig.empty and "field" in elig.columns:
        hit = elig[elig["field"].astype(str) == str(field)]
        if not hit.empty:
            elig_pct = round(float(hit["eligibility_pct"].iloc[0]), 1)
    return {
        "username": user.get("username"),
        "display_name": user.get("display_name") or user.get("username"),
        "program": user.get("program"),
        "department": user.get("department") or None,
        "field": field,
        "institution": user.get("institution"),
        "enrollment_year": user.get("enrollment_year"),
        "enrollment_status": user.get("enrollment_status") or "enrolled",
        "eligibility": {
            "label": "Field accessibility (ESSLCE pass-rate proxy)",
            "pct": elig_pct,
            "note": (
                "This is the field's exam pass rate, not a personal exam score. "
                "It keeps recommendations realistic without ranking a student "
                "on a credential they have not sat."
            ),
        },
    }


def labour_outlook(field: str | None, horizons: tuple[int, ...] = (3, 5)) -> dict:
    series = {}
    occupations = []
    for h in horizons:
        vac = forecast_vacancies(horizon=h)
        if field and "field" in vac.columns:
            vac = vac[vac["field"].astype(str) == str(field)]
        if vac.empty:
            series[str(h)] = []
            continue
        by_year = vac.groupby("period", as_index=False)["vacancies"].sum()
        series[str(h)] = [
            {"period": int(r.period), "vacancies": round(float(r.vacancies), 1)}
            for r in by_year.itertuples(index=False)
        ]
        if not occupations:
            occ = vac.groupby("occupation", as_index=False)["vacancies"].sum()
            occupations = [
                {"occupation": r.occupation, "vacancies": round(float(r.vacancies), 1)}
                for r in occ.sort_values("vacancies", ascending=False).itertuples(index=False)
            ]
    # SCOPE.STU.R2 minimum cell size applies to the count inside each row, not
    # to how many rows there are. The old check compared the number of
    # occupation *categories* with MIN_CELL_SIZE; every field maps to a single
    # occupation, so the panel (W.STU.02) was always withheld. A row is now
    # released when its own vacancy count reaches the threshold.
    released = [o for o in occupations if cell_released(o["vacancies"])]
    withheld = len(occupations) - len(released)
    return {
        "field": field,
        "horizons": list(horizons),
        "series": series,
        "occupations": released,
        "cell_withheld": withheld > 0,
        "cells_withheld": withheld,
        "min_cell_size": MIN_CELL_SIZE,
        "note": "Projected occupational vacancies for the student's field. Simulated Ethiopian structure.",
    }


def demand_comparison(field: str | None) -> dict:
    unconstrained = forecast_unconstrained(horizon=1)
    if unconstrained.empty:
        return {"field": field, "rows": []}
    year = int(unconstrained["academic_year"].max())
    now = unconstrained[unconstrained["academic_year"] == year]
    popularity = now.groupby("field", as_index=False)["unconstrained_demand"].sum()
    gap = supply_demand_gap(horizon=1, group=("field", "period"))
    gap = gap[gap["period"] == gap["period"].max()] if not gap.empty else gap
    labour = gap[["field", "labour_demand", "expected_graduates", "status", "severity"]] if not gap.empty else pd.DataFrame()
    merged = popularity.merge(labour, on="field", how="outer")
    rows = []
    for r in merged.itertuples(index=False):
        pop = float(getattr(r, "unconstrained_demand", 0) or 0)
        lab = float(getattr(r, "labour_demand", 0) or 0)
        rows.append({
            "field": r.field,
            "student_demand": round(pop, 1),
            "labour_demand": round(lab, 1),
            "divergence": round(pop - lab, 1),
            "is_own_field": str(r.field) == str(field) if field else False,
            "status": getattr(r, "status", None),
            "severity": int(getattr(r, "severity", 0) or 0),
        })
    rows.sort(key=lambda x: abs(x["divergence"]), reverse=True)
    return {
        "field": field,
        "period": year,
        "rows": rows,
        "note": (
            "Student demand is unconstrained Model 1 enrolment pressure. "
            "Labour demand is Model 2 occupational vacancies. "
            "A large positive divergence means popularity outruns jobs."
        ),
    }


def opportunities(field: str | None, program: str | None) -> dict:
    """Simulated feed. Not official MoE/MoLS circulars."""
    items = []
    fin = c9_finance.frame()
    if not fin.empty:
        sub = fin
        if program and "program" in sub.columns:
            hit = sub[sub["program"].astype(str) == str(program)]
            if not hit.empty:
                sub = hit
        elif field and "field" in sub.columns:
            hit = sub[sub["field"].astype(str) == str(field)]
            if not hit.empty:
                sub = hit
        latest = int(sub["year"].max())
        now = sub[sub["year"] == latest]
        rate = float(now["scholarship_availability"].mean()) if "scholarship_availability" in now.columns else 0.2
        items.append({
            "kind": "scholarship",
            "title": "Need-based cost-sharing support",
            "detail": (
                f"Simulated scholarship availability around {round(rate * 100)}% of "
                f"{program or field or 'this field'} places in {latest}."
            ),
            "year": latest,
            "field": field,
            "program": program,
        })
        items.append({
            "kind": "training",
            "title": "Stipend-linked workplace attachment",
            "detail": "Simulated from finance-support stipend rows — not a named ministry scheme.",
            "year": latest,
            "field": field,
            "program": program,
        })

    vac = c4_vacancies.frame()
    if not vac.empty:
        if field and "field" in vac.columns:
            vac = vac[vac["field"].astype(str) == str(field)]
        if not vac.empty:
            latest = int(vac["year"].max())
            now = vac[vac["year"] == latest]
            top = now.sort_values("vacancy_count", ascending=False).iloc[0]
            items.append({
                "kind": "internship",
                "title": f"Vacancy-linked placement · {top.get('occupation', 'occupation')}",
                "detail": (
                    f"{int(top['vacancy_count'])} simulated openings in "
                    f"{top.get('region', 'Ethiopia')} ({latest}). Not a job-board scrape."
                ),
                "year": latest,
                "field": field,
                "occupation": top.get("occupation"),
            })
            items.append({
                "kind": "job_fair",
                "title": f"{top.get('sector', 'Sector')} hiring window",
                "detail": "Simulated seasonal hiring signal from the vacancies table.",
                "year": latest,
                "field": field,
            })

    pub = c6_public.frame()
    if not pub.empty and "hiring_policy_state" in pub.columns:
        latest = int(pub["year"].max())
        open_ = pub[(pub["year"] == latest) & (pub["hiring_policy_state"].astype(str) != "freeze")]
        if not open_.empty:
            items.append({
                "kind": "training",
                "title": "Public-sector intake (not frozen)",
                "detail": "Simulated civil-service hiring pipeline — authorised planning data analogue.",
                "year": latest,
                "field": field,
            })

    kinds = ["scholarship", "internship", "training", "job_fair"]
    return {
        "kinds": kinds,
        "items": items,
        "official": False,
        "note": (
            "No official MoE or MoLS opportunities circular is on file. "
            "This feed is assembled from the simulated finance and vacancy tables."
        ),
    }


# ── What should I study? (student enters exam score and stream) ───────────────

STUDY_WEIGHTS = {"employment": 0.35, "job_outlook": 0.25, "pay": 0.20, "competition": 0.10, "near_home": 0.10}
_OUTLOOK_SCORE = {"shortage": 1.0, "balanced": 0.6, "oversupply": 0.2}
PASS_MARK, REMEDIAL_MARK = 50.0, 40.0          # 2019 E.C.: remedial entry 240/600 (men), 228/600 (women)


def study_options(stream: str, score_pct: float, region: str | None = None,
                  interest: str | None = None, female: bool = False, top: int = 20) -> dict:
    """Departments a student can enter with their national exam score, ranked
    by what happens to graduates: employment, the jobs outlook for the field
    (Model 3), pay, how crowded the department is, and distance from home.

    Transparent weights (STUDY_WEIGHTS), every factor returned. Not a fit
    classification and not a placement guarantee: placement is decided by the
    Ministry from all applicants' scores and choices.
    """
    from services import _datasets as ds
    from services import alignment_service as m3

    remedial_mark = REMEDIAL_MARK - (2.0 if female else 0.0)
    if score_pct >= PASS_MARK:
        route = "direct"
        route_text = "You passed the 50% mark: you can be placed directly into a degree programme."
    elif score_pct >= remedial_mark:
        route = "remedial"
        route_text = ("Below the 50% pass mark but above the remedial entry mark: you would join a "
                      "university's remedial programme first, and enter the department after passing it.")
    else:
        route = "not_eligible"
        route_text = ("Below the remedial entry mark: university entry is not open this year. Options are "
                      "TVET, a private institution's own admission, or retaking the exam.")

    if route == "not_eligible":
        return {"route": route, "route_text": route_text, "rows": [], "weights": STUDY_WEIGHTS,
                "score_pct": score_pct, "stream": stream, "n": 0}
    e = ds.enrollment()
    latest = int(e["year"].max())
    now = e[e["year"] == latest]
    # Natural-science stream fields are the STEM-designated ones (MoE bands).
    stem = now.groupby("field_of_study")["stem_designated"].max()
    natural = set(stem[stem == 1].index)
    band_fields = natural if stream == "natural" else set(now["field_of_study"]) - natural
    now = now[now["field_of_study"].isin(band_fields)]
    if interest:
        now = now[now["field_of_study"] == interest]
    o = ds.ethiopia("graduate_outcomes")
    o = o[o["year"] == o["year"].max()]
    pay = o.groupby(["institution", "program"])["median_earnings_etb"].median() / 12
    gap = m3.gap(horizon=1, group=("field", "period"))
    status = dict(zip(gap["field"], gap["status"])) if gap is not None and not gap.empty else {}

    rows = []
    for r in now.itertuples(index=False):
        if r.enrollment_count <= 0:
            continue                                      # not admitting this year (e.g. closed campus)
        per_place = float(r.applications_count) / max(float(r.enrollment_count), 1.0)
        rows.append({
            "institution": r.institution_name, "type": r.institution_type, "region": r.institution_state,
            "program": r.program_name, "field": r.field_of_study,
            "employment_rate_pct": round(float(r.employment_rate_6mo_pct), 1) if pd.notna(r.employment_rate_6mo_pct) else None,
            "median_pay_etb_month": int(round(float(pay.get((r.institution_name, r.program_name), float("nan")))))
            if (r.institution_name, r.program_name) in pay.index else None,
            "job_outlook": status.get(r.field_of_study, "balanced"),
            "applicants_per_place": round(per_place, 1),
            "competition": "high" if per_place >= 8 else "medium" if per_place >= 4 else "low",
            "tuition_etb_year": int(r.tuition_etb) if r.institution_type == "private" and pd.notna(r.tuition_etb) else None,
            "seats": int(r.enrollment_count),
        })
    if not rows:
        return {"route": route, "route_text": route_text, "rows": [], "weights": STUDY_WEIGHTS}
    df = pd.DataFrame(rows)

    def norm(s: pd.Series) -> pd.Series:
        s = s.astype(float)
        lo, hi = s.min(), s.max()
        return (s - lo) / (hi - lo) if hi > lo else s * 0 + 0.5

    df["f_employment"] = norm(df["employment_rate_pct"].fillna(df["employment_rate_pct"].median()))
    df["f_pay"] = norm(df["median_pay_etb_month"].fillna(df["median_pay_etb_month"].median()))
    df["f_job_outlook"] = df["job_outlook"].map(_OUTLOOK_SCORE).fillna(0.6)
    df["f_competition"] = 1 - norm(df["applicants_per_place"].clip(upper=df["applicants_per_place"].quantile(0.95)))
    df["f_near_home"] = (df["region"] == region).astype(float) if region else 0.5
    df["score"] = sum(df[f"f_{k}"] * w for k, w in STUDY_WEIGHTS.items()) * 100
    df = df.sort_values("score", ascending=False).head(top)
    out = []
    for r in df.to_dict(orient="records"):
        r["score"] = round(r["score"], 1)
        out.append(r)
    for r, (_, src) in zip(out, df.iterrows()):
        r["factors"] = [{"factor": k, "weight": w, "points": round(float(src[f"f_{k}"]) * w * 100, 1)}
                        for k, w in STUDY_WEIGHTS.items()]
        for k in STUDY_WEIGHTS:
            r.pop(f"f_{k}", None)
    import math
    for r in out:
        for k, v in list(r.items()):
            if isinstance(v, float) and not math.isfinite(v):
                r[k] = None
    return {
        "route": route, "route_text": route_text, "year": latest, "stream": stream,
        "score_pct": score_pct, "weights": STUDY_WEIGHTS, "n": len(out), "rows": out,
        "method": ("Departments open to your stream at public and private universities, ranked by graduate "
                   "employment (35%), the jobs outlook for the field (25%), pay (20%), how crowded the "
                   "department is (10%) and closeness to home (10%). Placement itself is decided by the "
                   "Ministry from every applicant's score and choices."),
    }
