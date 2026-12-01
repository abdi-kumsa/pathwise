"""
December 2026 review — Ministry of Labour and Skills pages (M1–M4).

In-process tests: the FastAPI app is driven through TestClient with a token
minted for the ``mol`` demo account, so no live server or Postgres is needed
(the role guard authorises from token claims and only consults the users table
behind a cache that degrades to the claims when the database is unreachable).

    python -m pytest backend/tests/test_review_mol.py -q

What is covered:
  M1  /api/model2/formal-informal carries people counts per period (observed
      2016–2026 plus forecast) and per region, with population-weighted shares.
  M2  /api/model2/public-pipeline carries public, private and combined hiring
      per year and per region, with the definitions and the estimate rule.
  M3  /api/model2/fdi-pipeline carries expected employment by region with the
      park names behind each figure.
  M4  /api/model2/migration carries the sector split of skilled emigration,
      where returnees work and invest, and the largest brain-drain sector per
      region — all marked as estimates.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("jwt")

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
from services import auth_service  # noqa: E402
from services import model2_service as m2  # noqa: E402

COUNTS = ("formal_wage_employment", "informal_employment", "self_employment", "underemployment")
SHARES = ("share_formal", "share_informal", "share_self_employment", "share_underemployment")


def _client_for(role: str, username: str) -> TestClient:
    token = auth_service.create_access_token(username, role, version=0)
    client = TestClient(main.app, raise_server_exceptions=False)
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client


@pytest.fixture(scope="module")
def mol():
    """Client signed in as the Ministry of Labour and Skills demo role."""
    return _client_for(auth_service.ROLE_MOL, "mol")


@pytest.fixture(scope="module")
def student():
    return _client_for(auth_service.ROLE_STUDENT, "student")


def _get(client: TestClient, path: str, **params) -> dict:
    r = client.get(path, params=params or None)
    assert r.status_code == 200, f"{path}: {r.status_code} {r.text[:300]}"
    return r.json()


# ── M1 Formal vs informal work: real numbers per type ─────────────────────────

class TestFormalInformalCounts:
    def test_payload_has_counts_per_period_and_region(self, mol):
        body = _get(mol, "/api/model2/formal-informal", horizon=3)
        assert body["not_from_job_board"] is True
        assert body["latest_year"] == 2026
        assert "population-weighted" in body["shares_method"].lower()
        national = body["national"]
        periods = [p["period"] for p in national]
        assert periods == sorted(periods)
        assert periods[:11] == list(range(2016, 2027)), "observed 2016–2026 come first"
        assert [p["kind"] for p in national[:11]] == ["actual"] * 11
        forecast = [p for p in national if p["kind"] == "forecast"]
        assert len(forecast) == 3 and all(p["period"] > 2026 for p in forecast)
        for p in national:
            for col in COUNTS:
                assert p[col] > 0, (p["period"], col)
            assert abs(sum(p[c] for c in COUNTS) - p["total_employment"]) <= 1

    def test_shares_are_population_weighted(self, mol):
        body = _get(mol, "/api/model2/formal-informal")
        latest = next(p for p in body["national"] if p["period"] == body["latest_year"])
        total = sum(latest[c] for c in COUNTS)
        for count, share in zip(COUNTS, SHARES):
            assert latest[share] == pytest.approx(latest[count] / total, abs=1e-3)
        assert sum(latest[s] for s in SHARES) == pytest.approx(1.0, abs=5e-3)

    def test_region_table_sums_to_the_national_figure(self, mol):
        body = _get(mol, "/api/model2/formal-informal")
        regions = body["by_region"]
        assert len(regions) == 14
        latest = next(p for p in body["national"] if p["period"] == body["latest_year"])
        for col in COUNTS:
            assert sum(r[col] for r in regions) == pytest.approx(latest[col], rel=1e-6)
        assert all(0 < r["share_formal"] < 1 for r in regions)

    def test_forecast_rows_are_kept_for_the_share_chart(self, mol):
        # Same horizon as the other tests: a different one would refit every
        # region x sector series instead of reading the forecast memo.
        body = _get(mol, "/api/model2/formal-informal", horizon=3)
        assert body["n"] == len(body["rows"]) > 0
        assert {"region", "sector", "period", "share_formal", *COUNTS} <= set(body["rows"][0])
        forecast_periods = {p["period"] for p in body["national"] if p["kind"] == "forecast"}
        assert forecast_periods == {r["period"] for r in body["rows"]} == {2027, 2028, 2029}


# ── M2 Public and private sector hiring ───────────────────────────────────────

class TestPublicPrivateHiring:
    def test_national_series_has_public_private_combined(self, mol):
        body = _get(mol, "/api/model2/public-pipeline")
        assert body["latest_year"] == 2026
        national = body["national"]
        assert [r["year"] for r in national] == list(range(2016, 2027))
        for r in national:
            assert r["combined_hiring"] == r["public_sector_hiring"] + r["private_sector_hiring"]
            assert r["public_sector_hiring"] == r["civil_service_hiring_plan"] + r["megaproject_staffing_demand"]
            assert r["private_sector_hiring"] > 0
            assert r["private_share_pct"] == pytest.approx(
                r["private_sector_hiring"] / r["combined_hiring"] * 100, abs=0.1)
            assert isinstance(r["freeze"], bool)

    def test_region_table_for_latest_year(self, mol):
        body = _get(mol, "/api/model2/public-pipeline")
        regions = body["by_region"]
        assert len(regions) == 14
        assert regions == sorted(regions, key=lambda r: -r["combined_hiring"])
        latest = next(r for r in body["national"] if r["year"] == body["latest_year"])
        for key in ("public_sector_hiring", "private_sector_hiring", "combined_hiring"):
            assert sum(r[key] for r in regions) == latest[key]
        assert {"region", "hiring_policy_state", "freeze", "private_share_pct"} <= set(regions[0])

    def test_definitions_and_estimate_rule_are_stated(self, mol):
        body = _get(mol, "/api/model2/public-pipeline")
        defs = body["definitions"]
        assert "civil-service" in defs["public_sector_hiring"] and "mega-project" in defs["public_sector_hiring"]
        assert "estimate" in defs["private_sector_hiring"]
        note = body["estimate_note"]
        assert "30%" in note and "manufacturing" in note, "rule quoted from calibration.yaml review_2026_12"

    def test_rows_keep_the_freeze_flag_and_gain_combined(self, mol):
        body = _get(mol, "/api/model2/public-pipeline")
        row = body["rows"][0]
        assert {"freeze", "public_sector_hiring", "private_sector_hiring", "combined_hiring"} <= set(row)


# ── M3 Investment and industrial parks: values by region ──────────────────────

class TestFdiByRegion:
    def test_by_region_values_and_parks(self, mol):
        body = _get(mol, "/api/model2/fdi-pipeline")
        assert body["latest_year"] == 2026
        regions = body["by_region"]
        assert len(regions) == 6, "ten parks in six regions"
        assert regions == sorted(regions, key=lambda r: -r["expected_employment"])
        assert sum(r["expected_employment"] for r in regions) == body["total_expected_employment"]
        assert sum(r["park_count"] for r in regions) == 10
        for r in regions:
            assert r["expected_employment"] > 0
            assert len(r["parks"]) == r["park_count"] >= 1
            assert 0 < r["share_pct"] <= 100
        assert sum(r["share_pct"] for r in regions) == pytest.approx(100, abs=0.5)

    def test_by_region_matches_the_park_rows(self, mol):
        body = _get(mol, "/api/model2/fdi-pipeline")
        latest = body["latest_year"]
        from collections import defaultdict
        totals = defaultdict(int)
        for r in body["rows"]:
            if r["year"] == latest:
                totals[r["region"]] += r["expected_employment"]
        assert {r["region"]: r["expected_employment"] for r in body["by_region"]} == dict(totals)
        assert "opening_year" in body["rows"][0], "timeline and park table inputs are unchanged"


# ── M4 Migration: brain drain by sector, returnee work and investment ─────────

class TestMigrationBySector:
    def test_sector_split_sorted_with_shares(self, mol):
        body = _get(mol, "/api/model2/migration")
        assert body["available"] is True
        bs = body["by_sector"]
        assert bs["available"] is True and bs["year"] == body["as_of"] == 2026
        emi = bs["emigration"]
        counts = [r["skilled_emigration_count"] for r in emi]
        assert counts == sorted(counts, reverse=True) and len(emi) == 8
        assert sum(r["share_pct"] for r in emi) == pytest.approx(100, abs=0.5)
        assert emi[0]["sector"] == "Health", "health-worker emigration is the documented concern"
        national = sum(r["skilled_emigration_count"] for r in body["rows"])
        assert abs(sum(counts) - national) <= len(body["rows"]), "sector split sums to the regional figures"

    def test_returnees_work_and_invest(self, mol):
        bs = _get(mol, "/api/model2/migration")["by_sector"]
        ret = bs["returnees"]
        emp = [r["returnee_employment_count"] for r in ret]
        assert emp == sorted(emp, reverse=True)
        assert all(r["returnee_investment_etb"] > 0 for r in ret)
        assert sum(r["share_pct"] for r in ret) == pytest.approx(100, abs=0.5)
        assert sum(r["investment_share_pct"] for r in ret) == pytest.approx(100, abs=0.5)
        assert ret[0]["sector"] == "Agriculture"
        rows = _get(mol, "/api/model2/migration")["rows"]
        assert abs(sum(emp) - sum(r["return_migration_count"] for r in rows)) <= len(rows)

    def test_per_year_series_and_estimate_note(self, mol):
        bs = _get(mol, "/api/model2/migration")["by_sector"]
        years = sorted({r["year"] for r in bs["series"]})
        assert years == list(range(2016, 2027))
        assert len(bs["series"]) == 11 * 8
        assert "health" in bs["estimate_note"].lower() and "IOM" in bs["estimate_note"]

    def test_regional_rows_carry_the_largest_brain_drain_sector(self, mol):
        body = _get(mol, "/api/model2/migration")
        top = body["by_sector"]["top_sector_by_region"]
        assert len(top) == 14
        for row in body["rows"]:
            expect = top[row["region"]]
            assert row["largest_brain_drain_sector"] == expect["sector"]
            assert row["largest_brain_drain_count"] == expect["skilled_emigration_count"]
            assert 0 < row["largest_brain_drain_share_pct"] <= 100
            assert row["largest_brain_drain_count"] <= row["skilled_emigration_count"]
        assert top["Addis Ababa"]["sector"] in {"ICT", "Finance"}, "capital weighted towards ICT and finance"


# ── Service-level guards ──────────────────────────────────────────────────────

class TestServiceGuards:
    def test_estimate_note_falls_back_when_key_is_unknown(self):
        note = m2.review_estimate_note("no_such_key")
        assert "estimate" in note.lower()

    def test_summaries_are_cached(self):
        assert m2.public_hiring_summary() is m2.public_hiring_summary()
        assert m2.fdi_region_summary() is m2.fdi_region_summary()
        assert m2.migration_by_sector() is m2.migration_by_sector()


# ── Authorisation: the four endpoints stay MoL / MoE / admin only ─────────────

@pytest.mark.parametrize("path", [
    "/api/model2/formal-informal",
    "/api/model2/public-pipeline",
    "/api/model2/fdi-pipeline",
    "/api/model2/migration",
])
def test_student_cannot_read_the_labour_endpoints(student, path):
    assert student.get(path).status_code == 403


def test_anonymous_is_refused():
    anon = TestClient(main.app, raise_server_exceptions=False)
    assert anon.get("/api/model2/migration").status_code == 401
