"""December 2026 page-by-page review, STUDENT role (items S1-S6).

Unit tests: no live server and no Postgres. The student identity comes from a
dependency override of student_scope, the profile write is captured instead of
hitting the users table, and the data functions read the parquet tables.

Run from backend/ (or from the repo root with the file path):

    python -m pytest tests/test_review_student.py -q
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("jwt")
pytest.importorskip("sqlalchemy")

_BACKEND = Path(__file__).resolve().parents[1]
_ROOT = _BACKEND.parent
for p in (str(_BACKEND), str(_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

DEMO = {
    "username": "student", "role": "STUDENT",
    "program": "BSc Civil Engineering", "field": "Engineering & Technology",
    "enrollment_year": 2023, "institution": "Addis Ababa University",
    "display_name": "Hanna Tesfaye Bekele", "enrollment_status": "enrolled",
    "profile_editable": True,
    "identity": {
        "full_name": "Hanna Tesfaye Bekele", "username": "student", "student_id": "AAU/0123/14",
        "email": "hanna.tesfaye@example.et", "phone": "+251 91 234 5678", "gender": "female",
        "date_of_birth": "2004-03-14", "home_region": "Oromia",
    },
}


@pytest.fixture(scope="module")
def app():
    import main
    from services.auth_service import student_scope
    main.app.dependency_overrides[student_scope] = lambda: dict(DEMO)
    yield main.app
    main.app.dependency_overrides.pop(student_scope, None)


@pytest.fixture(scope="module")
def client(app):
    from fastapi.testclient import TestClient
    return TestClient(app, raise_server_exceptions=False)


# ── S1 profile ────────────────────────────────────────────────────────────────

def test_profile_carries_identity_block():
    from services import student_service as stu
    p = stu.profile(dict(DEMO))
    ident = p["identity"]
    for key in ("full_name", "username", "student_id", "email", "phone", "gender", "date_of_birth",
                "home_region", "institution", "program", "department", "field", "enrollment_year",
                "expected_graduation_year"):
        assert key in ident, key
    assert ident["student_id"] == "AAU/0123/14"
    assert ident["department"] == "Civil Engineering"            # from the programme name
    assert p["department"] == "Civil Engineering"
    assert ident["programme_length_years"] == 5
    assert ident["expected_graduation_year"] == 2028
    assert ident["editable"] == ["display_name", "email", "phone", "home_region"]
    assert p["eligibility"]["note"]                               # eligibility card kept


def test_profile_department_falls_back_to_programme_for_every_degree_prefix():
    from services.student_service import department_from_programme, programme_length
    assert department_from_programme("BA Sociology") == "Sociology"
    assert department_from_programme("MD Medicine") == "Medicine"
    assert department_from_programme(None) is None
    assert programme_length("MD Medicine") == 6
    assert programme_length("BA Sociology") == 4


def test_profile_endpoint_returns_identity(client):
    r = client.get("/api/student/profile")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["identity"]["full_name"] == "Hanna Tesfaye Bekele"
    assert body["identity"]["email"].endswith("@example.et")


def test_patch_profile_writes_allowed_fields_and_audits(client, monkeypatch):
    from routers import student as router
    from services import student_service as stu
    written, audited = {}, []

    def fake_update(username, changes):
        written[username] = changes
        return sorted(changes)

    monkeypatch.setattr(stu, "update_profile", fake_update)
    monkeypatch.setattr(router, "log_audit", lambda user, action, resource=None, payload=None: audited.append((action, resource, payload)))
    monkeypatch.setattr(router, "student_scope", lambda user: {**DEMO, "identity": {**DEMO["identity"], **written.get("student", {})}})

    r = client.patch("/api/student/profile", json={"email": "new.name@example.et", "home_region": "Sidama", "phone": "0912 345 678"})
    assert r.status_code == 200, r.text
    assert written["student"] == {"email": "new.name@example.et", "home_region": "Sidama", "phone": "0912 345 678"}
    assert audited and audited[0][0] == "student_profile_update"
    assert audited[0][2]["fields"] == ["email", "home_region", "phone"]
    assert r.json()["identity"]["home_region"] == "Sidama"


@pytest.mark.parametrize("body", [
    {"email": "not-an-email"},
    {"phone": "call me"},
    {"display_name": "x"},
    {"display_name": "a" * 121},
    {},
])
def test_patch_profile_rejects_bad_input(client, monkeypatch, body):
    from services import student_service as stu
    monkeypatch.setattr(stu, "update_profile", lambda *a, **k: pytest.fail("must not reach the write"))
    r = client.patch("/api/student/profile", json=body)
    assert r.status_code == 422, r.text


def test_patch_profile_is_student_only(app, monkeypatch):
    """ADMIN may view the demo student through student_scope but not rewrite it."""
    from fastapi.testclient import TestClient
    from services.auth_service import student_scope
    from services import student_service as stu
    monkeypatch.setattr(stu, "update_profile", lambda *a, **k: pytest.fail("must not reach the write"))
    app.dependency_overrides[student_scope] = lambda: {**DEMO, "role": "ADMIN", "username": "admin"}
    try:
        r = TestClient(app, raise_server_exceptions=False).patch("/api/student/profile", json={"home_region": "Afar"})
    finally:
        app.dependency_overrides[student_scope] = lambda: dict(DEMO)
    assert r.status_code == 403


def test_update_profile_ignores_unknown_columns_and_requires_something():
    from services import student_service as stu
    with pytest.raises(ValueError):
        stu.update_profile("student", {"role": "ADMIN", "student_id": "HACK/1/1"})
    with pytest.raises(ValueError):
        stu.update_profile("student", {"display_name": "   "})


def test_identity_columns_exist_in_model_schema_and_migration():
    from models.user import User
    cols = set(User.__table__.columns.keys())
    for c in ("student_id", "email", "phone", "gender", "date_of_birth", "home_region"):
        assert c in cols, c
    schema = (_BACKEND / "db" / "schema.sql").read_text(encoding="utf-8")
    seed = (_BACKEND / "startup_seed.py").read_text(encoding="utf-8")
    main_src = (_BACKEND / "main.py").read_text(encoding="utf-8")
    for c in ("student_id", "email", "phone", "gender", "date_of_birth", "home_region"):
        assert c in schema and f"ADD COLUMN IF NOT EXISTS {c}" in seed, c
    assert "def apply_review_student_columns" in seed
    assert "apply_review_student_columns()" in main_src
    assert "AAU/0123/14" in seed


# ── S2 pay trend ──────────────────────────────────────────────────────────────

def test_pay_trend_is_nominal_and_real_per_year():
    from services import student_service as stu
    pt = stu.pay_trend("Engineering & Technology")
    years = [r["year"] for r in pt["series"]]
    assert years == list(range(2016, 2027))
    assert all(isinstance(r["nominal_etb_month"], int) and r["nominal_etb_month"] > 0 for r in pt["series"])
    assert all(isinstance(r["real_etb_month"], int) for r in pt["series"])
    last = pt["series"][-1]
    assert last["real_etb_month"] == last["nominal_etb_month"]       # restated in latest-year birr
    assert pt["series"][0]["real_etb_month"] > pt["series"][0]["nominal_etb_month"]
    assert pt["latest_etb_month"] == last["nominal_etb_month"]
    assert pt["compared_with"] == pt["year"] - 5
    assert pt["change_pct"] is not None and pt["real_change_pct"] is not None
    assert pt["real_change_pct"] < pt["change_pct"]
    assert pt["basis"] == "simulated estimate"
    assert "birr per month" in pt["method"] and "Simulated" in pt["method"]
    assert stu.pay_trend("No Such Field") is None


def test_labour_outlook_includes_pay_trend():
    from services import student_service as stu
    out = stu.labour_outlook("Law", horizons=(3,))
    assert out["pay_trend"]["field"] == "Law"
    assert len(out["pay_trend"]["series"]) == 11


# ── S3 fields short of graduates ──────────────────────────────────────────────

def test_demand_comparison_separates_shortage_fields():
    from services import student_service as stu
    out = stu.demand_comparison("Engineering & Technology")
    assert out["rows"]
    for r in out["rows"]:
        for k in ("coverage_pct", "unfilled_demand", "signed_gap", "expected_graduates", "status", "severity"):
            assert k in r, k
        assert r["unfilled_demand"] == pytest.approx(r["labour_demand"] - r["expected_graduates"], abs=0.2)
    assert out["shortage_rule"] in ("status", "positive_gap", "none")
    assert out["shortage_rule_text"]
    short = out["shortages"]
    if out["shortage_rule"] == "status":
        assert short and all(r["status"] == "shortage" for r in short)
    elif out["shortage_rule"] == "positive_gap":
        assert short and all(r["signed_gap"] > 0 for r in short)
    unfilled = [r["unfilled_demand"] for r in short]
    assert unfilled == sorted(unfilled, reverse=True)
    for r in short:
        assert r["reading"].startswith(f"{r['field']} is short of about ")
        assert "graduates a year" in r["reading"]


# ── S4 which field? ───────────────────────────────────────────────────────────

def test_study_options_rank_fields_with_reasons():
    from services import student_service as stu
    out = stu.study_options("natural", 60.0)
    by_field = out["by_field"]
    assert by_field, "a passing natural-science score opens at least one field"
    assert [r["rank"] for r in by_field] == list(range(1, len(by_field) + 1))
    scores = [r["mean_score"] for r in by_field]
    assert scores == sorted(scores, reverse=True)
    natural = {"Engineering & Technology", "Medicine & Health Sciences",
               "Natural & Computational Sciences", "Agriculture & Life Sciences"}
    rows_fields = {r["field"] for r in out["rows"]}
    for r in by_field:
        assert r["field"] in natural
        assert r["departments"] >= 1
        assert r["job_outlook"] in ("shortage", "balanced", "oversupply")
        assert r["median_pay_etb_month"] > 0 and 0 < r["employment_rate_pct"] <= 100
        assert "eligible department" in r["reason"] and "in work" in r["reason"]
        assert r["best_department"]
    assert rows_fields <= {r["field"] for r in by_field}
    assert out["weights"] == stu.STUDY_WEIGHTS                   # inputs and weights unchanged
    assert "simulated" in out["method_by_field"]
    # The interest filter narrows the field list to one.
    one = stu.study_options("natural", 60.0, interest="Law")
    assert one["by_field"] == [] or {r["field"] for r in one["by_field"]} == {"Law"}


def test_study_options_not_eligible_has_no_fields():
    from services import student_service as stu
    out = stu.study_options("social", 20.0)
    assert out["route"] == "not_eligible"
    assert out.get("by_field", []) == []


# ── S5 alternatives search ────────────────────────────────────────────────────

def test_match_field_is_case_insensitive_and_partial():
    from ml.model3.recommend import _match_field
    names = ["Engineering & Technology", "Law", "Natural & Computational Sciences",
             "Social Sciences & Humanities", "Medicine & Health Sciences", "Education"]
    assert _match_field("law", names) == "Law"
    assert _match_field("LAW", names) == "Law"
    assert _match_field("eng", names) == "Engineering & Technology"
    assert _match_field("health", names) == "Medicine & Health Sciences"
    assert _match_field("sciences", names) == "Medicine & Health Sciences"   # alphabetical tie-break, contains
    assert _match_field("nat", names) == "Natural & Computational Sciences"
    assert _match_field("xyz", names) is None
    assert _match_field("", names) is None
    assert _match_field(None, names) is None


def test_student_alternatives_mark_partial_match_as_current():
    from ml.model3.recommend import student_alternatives
    df = student_alternatives("engineering")
    assert df[df["is_current"]]["field"].tolist() == ["Engineering & Technology"]
    ranked = df[df["rank"].notna()]
    assert len(ranked) == len(df) - 1
    assert sorted(int(x) for x in ranked["rank"]) == list(range(1, len(df)))
    assert not student_alternatives("no such field")["is_current"].any()


# ── S6 pathways and estimate ──────────────────────────────────────────────────

def test_pathway_graph_links_every_programme():
    from ml.model3.pathways import pathway_graph
    g = pathway_graph()
    programs = {p["program"] for p in g["programs"]}
    linked = {e["source"] for e in g["edges"] if e["source_type"] == "program"}
    assert programs and programs == linked
    occupations = {o["occupation"] for o in g["occupations"]}
    assert {e["target"] for e in g["edges"] if e["target_type"] == "occupation"} == occupations
    assert "every programme" in g["note"]


def test_pathway_estimate_grade_adjustment_is_transparent():
    from services import student_service as stu
    base = stu.pathway_estimate("BSc Civil Engineering")
    assert base["grade"]["quartile"] is None
    assert base["employment_6mo_pct"] == base["unadjusted"]["employment_6mo_pct"]
    assert base["months_to_first_job"] == base["unadjusted"]["months_to_first_job"]
    assert base["occupations"] == [{"occupation": "Civil Engineer", "sector": "Construction"}]
    assert base["department"] == "Civil Engineering"
    assert base["basis"] == "simulated estimate"
    assert "75th" in base["method"] and "2-24 months" in base["method"]
    assert base["starting_pay_etb_month"] > 0

    dist = base["grade"]["distribution"]
    assert dist["band"] == "Natural science" and dist["p25"] < dist["p50"] < dist["p75"]
    top = stu.pathway_estimate("BSc Civil Engineering", "natural", exam_score=dist["p75"])
    bottom = stu.pathway_estimate("BSc Civil Engineering", "natural", exam_score=dist["p25"] - 0.1)
    mid = stu.pathway_estimate("BSc Civil Engineering", "natural", exam_score=dist["p50"])
    u = base["unadjusted"]
    assert top["grade"]["quartile"] == "top"
    assert top["months_to_first_job"] == pytest.approx(max(2.0, u["months_to_first_job"] * 0.8), abs=0.06)
    assert top["employment_6mo_pct"] == pytest.approx(min(98.0, u["employment_6mo_pct"] + 5), abs=0.06)
    assert bottom["grade"]["quartile"] == "bottom"
    assert bottom["months_to_first_job"] == pytest.approx(min(24.0, u["months_to_first_job"] * 1.25), abs=0.06)
    assert bottom["employment_12mo_pct"] == pytest.approx(max(5.0, u["employment_12mo_pct"] - 5), abs=0.06)
    assert mid["grade"]["quartile"] == "middle"
    assert mid["months_to_first_job"] == base["months_to_first_job"]
    for est in (top, bottom, mid):
        assert 2.0 <= est["months_to_first_job"] <= 24.0
        assert 5.0 <= est["employment_6mo_pct"] <= 98.0
    # Stream mismatch is explained, not silently corrected.
    social = stu.pathway_estimate("BSc Civil Engineering", "social", exam_score=50)
    assert social["stream_note"] and "Natural science" in social["stream_note"]
    assert top["stream_note"] is None


def test_pathway_estimate_accepts_gpa_and_rejects_unknown_programme():
    from services import student_service as stu
    hi = stu.pathway_estimate("BA Sociology", gpa=3.8)
    lo = stu.pathway_estimate("BA Sociology", gpa=2.0)
    assert hi["grade"]["input"] == "gpa" and hi["grade"]["quartile"] == "top"
    assert lo["grade"]["quartile"] == "bottom"
    assert hi["months_to_first_job"] < lo["months_to_first_job"]
    assert hi["occupations"][0]["occupation"] == "Social Worker"
    with pytest.raises(ValueError):
        stu.pathway_estimate("BSc Astrology")


def test_pathway_estimate_endpoint(client):
    r = client.get("/api/student/pathway-estimate",
                   params={"program": "BSc Civil Engineering", "stream": "natural", "exam_score": 70})
    assert r.status_code == 200, r.text
    body = r.json()
    for k in ("occupations", "employment_6mo_pct", "employment_12mo_pct", "months_to_first_job",
              "starting_pay_etb_month", "grade", "method", "basis"):
        assert k in body, k
    assert body["basis"] == "simulated estimate"
    assert client.get("/api/student/pathway-estimate", params={"program": "BSc Astrology"}).status_code == 404
    assert client.get("/api/student/pathway-estimate", params={"program": "LLB Law", "gpa": 4.5}).status_code == 422
    assert client.get("/api/student/pathway-estimate", params={"program": "LLB Law", "stream": "arts"}).status_code == 422
