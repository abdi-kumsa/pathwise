"""Admin ops and governance. ADMIN-only. SCOPE.ADM."""
from fastapi import APIRouter, Depends, HTTPException, Query

from services import admin_service
from services.auth_service import ROLE_ADMIN, get_current_user, require_roles

router = APIRouter(
    prefix="/admin",
    tags=["Admin"],
    dependencies=[Depends(require_roles(ROLE_ADMIN))],
)

_admin = require_roles(ROLE_ADMIN)


@router.get("/platform-health")  # /admin/platform-health
def platform_health():
    try:
        return admin_service.platform_health()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/dashboard")  # /admin/dashboard
def dashboard(
    year: int | None = Query(None, ge=2016, le=2026),
    region: str | None = Query(None, max_length=64),
    institution: str | None = Query(None, max_length=120),
    field: str | None = Query(None, max_length=80),
    group: str = Query("field", pattern="^(field|department)$"),
):
    """Management dashboard: students, intake, fields, universities, regions, graduates vs jobs, exam pipeline."""
    from services import dashboard_service
    try:
        return dashboard_service.dashboard(year, region or None, institution or None, field or None, group)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/models")  # /admin/models
def models():
    """Every model in use, whether it is loaded, what it predicts and its backtest accuracy."""
    from services.model_registry import registry
    try:
        return registry()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/metrics")  # /admin/metrics
def metrics(minutes: int = Query(60, ge=5, le=1440)):
    """Latency percentiles, error mix, requests per minute and process load."""
    from services import request_metrics
    return request_metrics.snapshot(minutes)


@router.get("/usage")  # /admin/usage
def usage(days: int = Query(30, ge=1, le=365)):
    """Sign-ins, page views and activity by role and day, from the audit log."""
    from services import dashboard_service
    try:
        return dashboard_service.usage(days)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/pipeline-status")  # /admin/pipeline-status
def pipeline_status():
    try:
        return admin_service.pipeline_status()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/data-quality")  # /admin/data-quality
def data_quality():
    try:
        return admin_service.data_quality()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/audit-log")  # /admin/audit-log
def audit_log(
    actor: str | None = Query(None),
    action: str | None = Query(None),
    resource: str | None = Query(None),
    since: str | None = Query(None),
    until: str | None = Query(None),
    limit: int = Query(500, ge=1, le=1000),
):
    """Searchable audit rows, newest first. This GET is not itself logged.

    `n` is the number of rows returned (at most `limit`); `total` is how many
    match the filters.
    """
    try:
        return admin_service.list_audit_log(
            actor=actor, action=action, resource=resource, since=since, until=until,
            limit=limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/audit-log/purge")  # /admin/audit-log/purge
def purge_audit_log(
    retention_days: int = Query(None, ge=30, le=3650,
                                description="Delete rows older than this; default AUDIT_RETENTION_DAYS"),
    actor: dict = Depends(get_current_user),
):
    """Apply the retention policy now. The purge is itself audited."""
    try:
        return admin_service.purge_audit_log(retention_days, actor=actor)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/scenarios")  # /admin/scenarios
def list_scenarios():
    try:
        return admin_service.list_scenarios()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.patch("/scenarios/{scenario_id}")
def patch_scenario(
    scenario_id: int,
    body: dict,
    actor: dict = Depends(_admin),
):
    """Approve / reject / archive. Does not flip official_forecast."""
    status = (body or {}).get("status")
    if not status:
        raise HTTPException(status_code=422, detail="status is required")
    try:
        return admin_service.patch_scenario(scenario_id, status=status, actor=actor)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
