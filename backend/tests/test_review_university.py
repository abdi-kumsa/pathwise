"""University pages, December 2026 page-by-page review (U1-U5).

Runs in-process against the FastAPI app, no live server required:

    python -m pytest backend/tests/test_review_university.py -q

Authentication follows test_api.py: the seeded `university` demo account is
signed in through /api/auth/login when the user store is reachable. When it is
not (no Postgres on this machine), the same account is impersonated through a
dependency override so the row scoping under test is identical either way.
"""
from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

INSTITUTION = "Addis Ababa University"
DEMO_PASSWORD = os.getenv("DEMO_PASSWORD", "pathwise123")


def _no_nan(obj, path="$"):
    """JSON must never carry NaN: the frontend formatters print it as 'NaN%'."""
    if isinstance(obj, float):
        assert not math.isnan(obj), f"NaN at {path}"
    elif isinstance(obj, dict):
        for k, v in obj.items():
            _no_nan(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj[:50]):
            _no_nan(v, f"{path}[{i}]")


@pytest.fixture(scope="module")
def uni():
    """Client signed in as the university demo account."""
    from main import app
    from services import auth_service

    client = TestClient(app)
    token = None
    try:
        r = client.post("/api/auth/login",
                        data={"username": "university", "password": DEMO_PASSWORD})
        if r.status_code == 200:
            token = r.json()["access_token"]
    except Exception:
        token = None

    if token:
        client.headers["Authorization"] = f"Bearer {token}"
    else:
        app.dependency_overrides[auth_service.get_current_user] = lambda: {
            "username": "university",
            "role": auth_service.ROLE_UNIVERSITY,
            "institution": INSTITUTION,
        }
    yield client
    app.dependency_overrides.pop(auth_service.get_current_user, None)


@pytest.fixture(scope="module")
def programmes(uni):
    body = uni.get("/api/institution/portfolio").json()
    return {p["program"] for p in body["programs"]}


# ── U1: overview trends ───────────────────────────────────────────────────────

class TestOverviewTrends:

    def test_profile_carries_four_trend_families(self, uni):
        body = uni.get("/api/institution/me").json()
        assert body["institution"] == INSTITUTION
        trends = body["trends"]
        years = [t["year"] for t in trends]
        assert years == sorted(years) and years[0] == 2016 and years[-1] == 2026
        keys = {
            "employment_6mo_pct", "completion_rate_pct", "retention_rate_pct",
            "self_sponsored_share_pct", "publicly_financed_share_pct",
            "international_programme_count", "international_student_count",
            "accreditation_share_pct", "program_quality_index",
        }
        for t in trends:
            assert keys <= set(t), t
        _no_nan(body)

    def test_financing_shares_sum_to_one_hundred(self, uni):
        trends = uni.get("/api/institution/me").json()["trends"]
        for t in trends:
            if t["self_sponsored_share_pct"] is None:
                continue
            assert 0 <= t["self_sponsored_share_pct"] <= 100
            assert abs(t["self_sponsored_share_pct"] + t["publicly_financed_share_pct"] - 100) < 0.11

    def test_new_series_are_labelled_estimates(self, uni):
        notes = uni.get("/api/institution/me").json()["trends_notes"]
        assert notes["financing"].startswith("Estimate:")
        assert notes["academic_quality"].startswith("Estimate:")
        assert "0.7" in notes["financing"]          # the sponsorship rule
        assert "82%" in notes["academic_quality"]   # the dormitory rule


# ── U3: denial causes, capacity drivers, dropout by field ────────────────────

class TestFunnelDenials:

    def test_cause_labels_cover_every_layer2_rule(self):
        from services import institution_service as s
        assert s.constraint_cause("available_seats") == "Capacity (seats)"
        assert s.constraint_cause("program_capacity") == "Capacity (seats)"
        assert s.constraint_cause("approved_intake_quota") == "Capacity (seats)"
        assert s.constraint_cause("esslce_eligibility") == "Entry requirement"
        assert s.constraint_cause("entrance_exam_cutoff") == "Entry requirement"
        assert s.constraint_cause("program_suspension") == "Programme suspended"
        assert s.constraint_cause("band_allocation") == "Placement directive"
        assert s.constraint_cause("none") == "No constraint"
        assert s.constraint_cause(None) == "No constraint"

    def test_denial_rate_arithmetic(self):
        from services import institution_service as s
        assert s.denial_rate_pct(200, 150) == 25.0
        assert s.denial_rate_pct(100, 100) == 0.0
        assert s.denial_rate_pct(100, 120) == 0.0      # over-offers never go negative
        assert s.denial_rate_pct(0, 0) is None

    def test_funnel_rows_carry_denial_and_cause(self, uni, programmes):
        body = uni.get("/api/institution/funnel").json()
        _no_nan(body)
        causes = set(__import__("services.institution_service", fromlist=["x"]).CONSTRAINT_CAUSE.values())
        assert body["rows"], "funnel is empty"
        for row in body["rows"]:
            assert row["denial_cause"] in causes
            if row["denial_rate_pct"] is not None:
                assert 0 <= row["denial_rate_pct"] <= 100
        denial = body["denial"]
        assert denial["year"] == body["latest_year"]
        assert denial["rows"], "no latest-year denial rows"
        assert {r["program"] for r in denial["rows"]} <= programmes
        assert set(denial["causes"]) <= causes
        rates = [r["denial_rate_pct"] or 0 for r in denial["rows"]]
        assert rates == sorted(rates, reverse=True)
        assert denial["note"].startswith("Estimate:")

    def test_capacity_drivers_sit_behind_each_denial(self, uni):
        denial = uni.get("/api/institution/funnel").json()["denial"]
        wanted = {"faculty_student_ratio", "academic_staff_count", "laboratory_count",
                  "classroom_count", "dormitory_beds", "students_on_roll", "beds_per_student"}
        with_drivers = [r for r in denial["rows"] if wanted <= set(r)]
        assert with_drivers, "no programme carries capacity drivers"
        for r in with_drivers:
            if r["beds_per_student"] is not None:
                assert abs(r["beds_per_student"] - r["dormitory_beds"] / r["students_on_roll"]) < 0.01

    def test_dropout_by_field_with_institution_mean(self, uni):
        d = uni.get("/api/institution/funnel").json()["dropout_by_field"]
        assert d["rows"] and d["institution_mean_pct"] is not None
        assert len({r["field"] for r in d["rows"]}) == len(d["rows"])
        lo = min(r["dropout_rate_pct"] for r in d["rows"])
        hi = max(r["dropout_rate_pct"] for r in d["rows"])
        assert lo <= d["institution_mean_pct"] <= hi


# ── U4: graduate outcomes by department ──────────────────────────────────────

class TestOutcomesByDepartment:

    def test_by_programme_and_by_field(self, uni, programmes):
        body = uni.get("/api/institution/graduate-outcomes").json()
        _no_nan(body)
        assert body["rows"]                       # aggregate charts keep their input
        by_prog = body["by_programme"]
        assert by_prog and {p["program"] for p in by_prog} <= programmes
        for p in by_prog:
            assert p["field"] and 0 <= p["employment_rate_pct"] <= 100
            assert p["median_pay_etb_month"] > 0
            assert p["months_to_first_job"] is None or 2 <= p["months_to_first_job"] <= 24
        by_field = body["by_field"]
        assert sum(f["programmes"] for f in by_field) == len(by_prog)
        assert {f["field"] for f in by_field} == {p["field"] for p in by_prog}
        assert body["months_to_first_job_note"].startswith("Estimate:")

    def test_employment_by_field_over_the_years(self, uni):
        body = uni.get("/api/institution/graduate-outcomes").json()
        series = body["employment_by_field_years"]
        years = [s["year"] for s in series]
        assert years == sorted(years) and years[0] == 2016 and years[-1] == body["by_department_year"]
        for f in body["fields"]:
            assert f in series[-1], f"{f} missing from the latest year"


# ── U5: money by department ──────────────────────────────────────────────────

class TestMoneyByDepartment:

    def test_departments_sorted_by_funding_gap_with_totals(self, uni, programmes):
        body = uni.get("/api/institution/resources").json()
        _no_nan(body)
        dept = body["departments"]
        rows = dept["rows"]
        assert rows and {r["program"] for r in rows} <= programmes
        gaps = [r["funding_gap_etb"] for r in rows]
        assert gaps == sorted(gaps, reverse=True)
        for r in rows:
            assert r["funding_gap_etb"] == r["budget_requirement_etb"] - r["budget_allocation_etb"]
            assert abs(r["coverage_pct"] - r["budget_allocation_etb"] / r["budget_requirement_etb"] * 100) < 0.11
            if r["students_on_roll"]:
                assert r["cost_per_student_etb"] == round(r["budget_allocation_etb"] / r["students_on_roll"])
        t = dept["totals"]
        assert t["departments"] == len(rows)
        assert t["revenue_etb"] == sum(r["revenue_etb"] for r in rows)
        assert t["budget_allocation_etb"] == sum(r["budget_allocation_etb"] for r in rows)
        assert t["budget_requirement_etb"] == sum(r["budget_requirement_etb"] for r in rows)
        assert t["funding_gap_etb"] == t["budget_requirement_etb"] - t["budget_allocation_etb"]
        assert dept["note"].startswith("Estimate:") and "72%" in dept["note"]

    def test_legacy_resource_block_is_untouched(self, uni):
        body = uni.get("/api/institution/resources").json()
        assert body["funnel"] and body["programs"]
        assert "cost_per_enrollment" in body
