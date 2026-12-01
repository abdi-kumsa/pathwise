"""Unit tests for the in-memory request metrics behind Platform health."""
from services import request_metrics as rm


def setup_function():
    rm.reset()


def test_groups_follow_the_api_area():
    assert rm.group_of("/api/model1/forecast") == "model1"
    assert rm.group_of("/health") == "health"
    assert rm.group_of("/") == "root"


def test_unmatched_paths_share_one_bucket():
    for i in range(50):
        rm.record(f"/api/scan-{i}", None, 404, 1.0)
    snap = rm.snapshot(5)
    assert [g["group"] for g in snap["by_group"]] == ["unmatched"]
    assert len(snap["slowest_routes"]) == 1


def test_percentiles_and_status_mix():
    for ms in range(1, 101):
        rm.record("/api/admin/models", "/api/admin/models", 200, float(ms))
    rm.record("/api/admin/models", "/api/admin/models", 500, 1000.0)
    snap = rm.snapshot(5)
    o = snap["overall"]
    assert o["requests"] == 101
    assert 49 <= o["p50_ms"] <= 52
    assert o["max_ms"] == 1000.0
    assert snap["status_mix"]["5xx"] == 1
    assert snap["server_error_rate_pct"] > 0


def test_docs_are_not_counted():
    rm.record("/docs", None, 200, 1.0)
    assert rm.snapshot(5)["overall"]["requests"] == 0
