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


# Standard programme lengths (years). reference/programs.csv carries no
# duration column, so the MoE norms are listed here: medicine six years,
# engineering and law five, other first degrees four.
PROGRAMME_YEARS = {
    "MD Medicine": 6,
    "BSc Civil Engineering": 5,
    "BSc Electrical & Computer Engineering": 5,
    "BSc Mechanical Engineering": 5,
    "LLB Law": 5,
}
DEFAULT_PROGRAMME_YEARS = 4
_DEGREE_PREFIXES = ("BSc ", "BA ", "BEd ", "LLB ", "MD ", "MSc ", "MA ")


def programme_length(program: str | None) -> int:
    return PROGRAMME_YEARS.get(str(program), DEFAULT_PROGRAMME_YEARS)


def department_from_programme(program: str | None) -> str | None:
    """The app calls programmes departments; the SIS file carries no separate
    department column, so the department is the programme name without its
    degree prefix ("BSc Civil Engineering" -> "Civil Engineering")."""
    if not program:
        return None
    name = str(program)
    for prefix in _DEGREE_PREFIXES:
        if name.startswith(prefix):
            return name[len(prefix):]
    return name


def profile(user: dict) -> dict:
    field = user.get("field")
    program = user.get("program")
    year = user.get("enrollment_year")
    elig_pct = None
    elig = eligibility_by_field()
    if field and not elig.empty and "field" in elig.columns:
        hit = elig[elig["field"].astype(str) == str(field)]
        if not hit.empty:
            elig_pct = round(float(hit["eligibility_pct"].iloc[0]), 1)
    department = user.get("department") or department_from_programme(program)
    ident = user.get("identity") or {}
    length = programme_length(program)
    identity = {
        "full_name": ident.get("full_name") or user.get("display_name") or user.get("username"),
        "username": ident.get("username") or user.get("username"),
        "student_id": ident.get("student_id"),
        "email": ident.get("email"),
        "phone": ident.get("phone"),
        "gender": ident.get("gender"),
        "date_of_birth": ident.get("date_of_birth"),
        "home_region": ident.get("home_region"),
        "institution": user.get("institution"),
        "program": program,
        "department": department,
        "field": field,
        "enrollment_year": year,
        "programme_length_years": length,
        "expected_graduation_year": int(year) + length if year else None,
        "editable": list(PROFILE_EDITABLE) if user.get("profile_editable") else [],
        "note": (
            "Student ID, programme, institution and year of entry come from the registrar's record and "
            "cannot be changed here. Expected graduation is year of entry plus the standard programme "
            f"length ({length} years for this programme)."
        ),
    }
    return {
        "username": user.get("username"),
        "display_name": user.get("display_name") or user.get("username"),
        "program": program,
        "department": department,
        "department_source": "programme name" if department and not user.get("department") else None,
        "field": field,
        "institution": user.get("institution"),
        "enrollment_year": year,
        "enrollment_status": user.get("enrollment_status") or "enrolled",
        "identity": identity,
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


PROFILE_EDITABLE = ("display_name", "email", "phone", "home_region")


def update_profile(username: str, changes: dict) -> list[str]:
    """Write the fields a student may change on their own row. Returns the
    names of the columns written, for the audit row. Length and format rules
    are enforced by schemas.student.StudentProfileUpdate before this runs."""
    from db.database import SessionLocal
    from models.user import User

    clean = {}
    for key, value in changes.items():
        if key not in PROFILE_EDITABLE or value is None:
            continue
        value = value.strip() if isinstance(value, str) else value
        if key == "display_name" and not value:
            raise ValueError("Name cannot be empty.")
        clean[key] = value or None
    if not clean:
        raise ValueError("Nothing to update.")
    session = SessionLocal()
    try:
        row = session.query(User).filter(User.username == username).first()
        if row is None:
            raise LookupError("Account not found.")
        for key, value in clean.items():
            setattr(row, key, value)
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
    return sorted(clean)


# ── S2: pay trend for the field ───────────────────────────────────────────────

def pay_trend(field: str | None) -> dict | None:
    """Median monthly starting pay of graduates in a field, 2016-2026, nominal
    and restated in latest-year birr with the consumer price index (the same
    deflation labour_market_service.pay_prospects uses). Simulated estimate."""
    from services import _datasets as ds

    o = ds.ethiopia("graduate_outcomes")
    if field and "field" in o.columns:
        o = o[o["field"].astype(str) == str(field)]
    if o.empty:
        return None
    cpi = ds.ethiopia("macro_financial").set_index("year")["cpi_index"]
    latest = int(o["year"].max())
    base = latest - 5
    monthly = o.groupby("year")["median_earnings_etb"].median() / 12
    cpi_latest = float(cpi.get(latest, float("nan")))
    series = []
    for year, nominal in monthly.items():
        year = int(year)
        cpi_year = float(cpi.get(year, float("nan")))
        real = nominal * cpi_latest / cpi_year if cpi_year == cpi_year and cpi_latest == cpi_latest else None
        series.append({
            "year": year,
            "nominal_etb_month": int(round(float(nominal))),
            "real_etb_month": int(round(float(real))) if real is not None else None,
        })
    now = float(monthly.get(latest))
    then = float(monthly.get(base)) if base in monthly.index else None
    cpi_base = float(cpi.get(base, float("nan")))
    infl = cpi_latest / cpi_base if cpi_base == cpi_base and cpi_latest == cpi_latest else None
    return {
        "field": field,
        "year": latest,
        "compared_with": base,
        "series": series,
        "latest_etb_month": int(round(now)),
        "change_pct": round((now / then - 1) * 100, 1) if then else None,
        "real_change_pct": round((now / then / infl - 1) * 100, 1) if then and infl else None,
        "inflation_over_period_pct": round((infl - 1) * 100, 1) if infl else None,
        "basis": "simulated estimate",
        "method": (
            "Median starting salary of graduates in the field: the median of each department's median "
            "annual earnings across institutions, divided by 12, in birr per month. The real line restates "
            f"every year in {latest} birr using the consumer price index. Simulated series, not a wage survey."
        ),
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
        "pay_trend": pay_trend(field),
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
    gap_cols = ["field", "labour_demand", "expected_graduates", "status", "severity", "signed_gap", "coverage_pct"]
    labour = gap[[c for c in gap_cols if c in gap.columns]] if not gap.empty else pd.DataFrame()
    merged = popularity.merge(labour, on="field", how="outer")
    rows = []
    for r in merged.itertuples(index=False):
        pop = float(getattr(r, "unconstrained_demand", 0) or 0)
        lab = float(getattr(r, "labour_demand", 0) or 0)
        grads = float(getattr(r, "expected_graduates", 0) or 0)
        cov = getattr(r, "coverage_pct", None)
        rows.append({
            "field": r.field,
            "student_demand": round(pop, 1),
            "labour_demand": round(lab, 1),
            "expected_graduates": round(grads, 1),
            "divergence": round(pop - lab, 1),
            # Openings a year the field's graduates will not fill (Model 3 signed gap).
            "unfilled_demand": round(lab - grads, 1),
            "signed_gap": round(lab - grads, 1),
            "coverage_pct": round(float(cov), 1) if cov is not None and pd.notna(cov) else None,
            "is_own_field": str(r.field) == str(field) if field else False,
            "status": getattr(r, "status", None),
            "severity": int(getattr(r, "severity", 0) or 0),
        })
    rows.sort(key=lambda x: abs(x["divergence"]), reverse=True)
    # Fields short of graduates (S3). The gap status is the rule; when no field
    # reaches the shortage threshold (coverage below 85%), fall back to every
    # field whose demand exceeds its graduates and say so.
    short = [r for r in rows if r["status"] == "shortage"]
    rule = "status"
    rule_text = "Fields whose expected graduates cover less than 85% of labour demand (Model 3 status 'shortage')."
    if not short:
        short = [r for r in rows if r["signed_gap"] > 0]
        rule = "positive_gap" if short else "none"
        rule_text = (
            "No field is below the 85% coverage threshold this year, so every field whose labour demand exceeds "
            "its expected graduates is shown." if short else "No field has more labour demand than graduates this year."
        )
    short = sorted(short, key=lambda r: r["unfilled_demand"], reverse=True)
    for r in short:
        r["reading"] = f"{r['field']} is short of about {int(round(r['unfilled_demand'], -1)):,} graduates a year"
    return {
        "field": field,
        "period": year,
        "rows": rows,
        "shortages": short,
        "shortage_rule": rule,
        "shortage_rule_text": rule_text,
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
        return {"route": route, "route_text": route_text, "rows": [], "by_field": [], "weights": STUDY_WEIGHTS,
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
        return {"route": route, "route_text": route_text, "rows": [], "by_field": [], "weights": STUDY_WEIGHTS,
                "score_pct": score_pct, "stream": stream, "n": 0}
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
    by_field = _study_by_field(df, status)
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
        "by_field": by_field,
        "method_by_field": (
            "Fields are ranked by the average score of their eligible departments, using the same five "
            "weighted factors as the department table. The reason line restates the field's own figures; "
            "it is guidance from simulated outcomes, not a prediction for one student."
        ),
        "method": ("Departments open to your stream at public and private universities, ranked by graduate "
                   "employment (35%), the jobs outlook for the field (25%), pay (20%), how crowded the "
                   "department is (10%) and closeness to home (10%). Placement itself is decided by the "
                   "Ministry from every applicant's score and choices."),
    }


_OUTLOOK_TEXT = {
    "shortage": "employers are short of graduates in this field",
    "balanced": "graduate supply and job openings are roughly balanced",
    "oversupply": "there are more graduates than openings, so competition for jobs is stronger",
}


def _study_by_field(df: pd.DataFrame, status: dict) -> list[dict]:
    """Which field? One row per field open to the student: how many eligible
    departments, their average score, employment, pay and the Model 3 labour-
    market status, ranked by average score with a plain-language reason."""
    if df.empty:
        return []
    avg_emp = float(df["employment_rate_pct"].mean())
    avg_pay = float(df["median_pay_etb_month"].median())
    out = []
    for field, g in df.groupby("field"):
        emp = float(g["employment_rate_pct"].mean())
        pay = float(g["median_pay_etb_month"].median())
        outlook = status.get(field, "balanced")
        best = g.sort_values("score", ascending=False).iloc[0]
        emp_word = "above" if emp >= avg_emp + 1 else "below" if emp <= avg_emp - 1 else "about"
        pay_word = "above" if pay >= avg_pay * 1.05 else "below" if pay <= avg_pay * 0.95 else "about"
        reason = (
            f"{len(g)} eligible department{'s' if len(g) != 1 else ''}; {emp:.0f}% of graduates are in work "
            f"six months after finishing ({emp_word} the {avg_emp:.0f}% average for your options); median "
            f"starting pay about ETB {pay:,.0f} a month ({pay_word} the ETB {avg_pay:,.0f} median); "
            f"{_OUTLOOK_TEXT.get(outlook, outlook)}."
        )
        out.append({
            "field": field,
            "departments": int(len(g)),
            "mean_score": round(float(g["score"].mean()), 1),
            "employment_rate_pct": round(emp, 1),
            "median_pay_etb_month": int(round(pay)),
            "job_outlook": outlook,
            "seats": int(g["seats"].sum()),
            "best_department": str(best["program"]),
            "best_institution": str(best["institution"]),
            "reason": reason,
        })
    out.sort(key=lambda r: r["mean_score"], reverse=True)
    for i, r in enumerate(out, start=1):
        r["rank"] = i
    return out


# ── S6: what job, and how soon, for a programme and a grade ───────────────────

STREAM_BAND = {"natural": "Natural science", "social": "Social science"}
GRADE_RULE = {
    "top": {"months_factor": 0.8, "employment_points": 5},
    "middle": {"months_factor": 1.0, "employment_points": 0},
    "bottom": {"months_factor": 1.25, "employment_points": -5},
}
MONTHS_RANGE = (2.0, 24.0)
EMPLOYMENT_RANGE = (5.0, 98.0)
GPA_TOP, GPA_BOTTOM = 3.5, 2.5
_GRADE_TEXT = {
    "top": ("top quartile of the field's exam scores, so the wait is shortened by a fifth and the "
            "employment share raised by 5 points"),
    "middle": "middle half of the field's exam scores, so the programme averages are used unchanged",
    "bottom": ("bottom quartile of the field's exam scores, so the wait is lengthened by a quarter and the "
               "employment share lowered by 5 points"),
}


def _clip(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def pathway_estimate(program: str, stream: str | None = None,
                     exam_score: float | None = None, gpa: float | None = None) -> dict:
    """For one programme: the occupation(s) it leads to, the share of graduates
    in work at six and twelve months, the typical wait for a first job and
    starting pay, with a transparent adjustment for where the student's grade
    sits in the field's exam distribution. Simulated estimate throughout."""
    from services import _datasets as ds
    from ml.features.model2 import c4_vacancies

    e = ds.enrollment()
    prog = e[e["program_name"].astype(str) == str(program)]
    if prog.empty:
        raise ValueError(f"Unknown programme {program!r}.")
    field = str(prog["field_of_study"].iloc[0])
    latest_e = int(prog["year"].max())
    now_e = prog[prog["year"] == latest_e]
    emp6 = float(now_e["employment_rate_6mo_pct"].mean())

    o = ds.ethiopia("graduate_outcomes")
    o_prog = o[o["program"].astype(str) == str(program)]
    latest_o = int(o_prog["year"].max()) if not o_prog.empty else latest_e
    now_o = o_prog[o_prog["year"] == latest_o]
    emp12 = float(now_o["graduate_employment_rate_pct"].mean()) if not now_o.empty else emp6
    months = float(now_o["median_months_to_first_job"].mean()) if not now_o.empty else None
    pay = float(now_o["median_earnings_etb"].median()) / 12 if not now_o.empty else None
    institutions = int(now_o["institution"].nunique()) if not now_o.empty else int(now_e["institution_name"].nunique())

    vac = c4_vacancies.frame()
    occ = (vac[vac["field"].astype(str) == field][["occupation", "sector"]].drop_duplicates()
           if not vac.empty else pd.DataFrame(columns=["occupation", "sector"]))
    occupations = [{"occupation": r.occupation, "sector": r.sector} for r in occ.itertuples(index=False)]

    x = ds.ethiopia("exam_placement")
    xf = x[x["field"].astype(str) == field]
    band = str(xf["band"].iloc[0]) if not xf.empty else STREAM_BAND.get(stream or "")
    dist = None
    if not xf.empty:
        row = xf[xf["year"] == xf["year"].max()].iloc[0]
        dist = {
            "year": int(row["year"]), "band": band,
            "p25": round(float(row["exam_score_p25"]), 1),
            "p50": round(float(row["exam_score_p50"]), 1),
            "p75": round(float(row["exam_score_p75"]), 1),
            "cutoff": round(float(row["program_cutoff_score"]), 1),
        }

    quartile = None
    grade_input = None
    if exam_score is not None and dist is not None:
        grade_input = "exam"
        quartile = "top" if exam_score >= dist["p75"] else "bottom" if exam_score < dist["p25"] else "middle"
    elif gpa is not None:
        grade_input = "gpa"
        quartile = "top" if gpa >= GPA_TOP else "bottom" if gpa < GPA_BOTTOM else "middle"
    rule = GRADE_RULE[quartile or "middle"]

    adj_months = _clip(months * rule["months_factor"], *MONTHS_RANGE) if months is not None else None
    adj6 = _clip(emp6 + rule["employment_points"], *EMPLOYMENT_RANGE)
    adj12 = _clip(emp12 + rule["employment_points"], *EMPLOYMENT_RANGE)

    stream_note = None
    if stream and band and STREAM_BAND.get(stream) and STREAM_BAND[stream] != band:
        stream_note = (f"{program} is placed from the {band} stream; you gave {STREAM_BAND[stream]}, so the "
                       f"{band} exam distribution is used for the comparison.")
    same_rate_note = None
    if abs(emp6 - emp12) < 0.05:
        same_rate_note = ("The six-month and one-year rates are the same figure in the simulated tables, so the "
                          "one-year share is not higher than the six-month one.")
    return {
        "program": program,
        "field": field,
        "department": department_from_programme(program),
        "occupations": occupations,
        "year": latest_o,
        "institutions": institutions,
        "employment_6mo_pct": round(adj6, 1),
        "employment_12mo_pct": round(adj12, 1),
        "months_to_first_job": round(adj_months, 1) if adj_months is not None else None,
        "starting_pay_etb_month": int(round(pay)) if pay is not None else None,
        "unadjusted": {
            "employment_6mo_pct": round(emp6, 1),
            "employment_12mo_pct": round(emp12, 1),
            "months_to_first_job": round(months, 1) if months is not None else None,
        },
        "grade": {
            "input": grade_input,
            "exam_score": exam_score,
            "gpa": gpa,
            "quartile": quartile,
            "distribution": dist,
            "rule": rule,
            "text": _GRADE_TEXT[quartile] if quartile else "No grade given, so the programme averages are shown unchanged.",
        },
        "stream": stream,
        "stream_note": stream_note,
        "same_rate_note": same_rate_note,
        "basis": "simulated estimate",
        "method": (
            f"Programme averages across {institutions} institutions for {latest_o}: share of graduates in work at "
            "six months (enrolment table) and at one year (graduate outcomes table), median months to a first job, "
            "and median annual earnings divided by 12. Grade adjustment: an exam score at or above the field's 75th "
            "percentile shortens the wait by 20% and adds 5 points to employment; below the 25th percentile lengthens "
            "it by 25% and subtracts 5 points; otherwise unchanged. A GPA of 3.5 or more counts as top quartile and "
            "below 2.5 as bottom (a stated rule, not a distribution). Results are capped at 2-24 months and 5-98%. "
            "Every figure is a simulated estimate, not a placement or job offer."
        ),
    }
