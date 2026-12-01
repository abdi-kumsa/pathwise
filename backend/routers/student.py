"""
Student-facing Model 3 slices and Wave 5 widgets.

Widget paths for W.STU.01–09. ADMIN satisfies require_roles as a superset.
Identity is JWT `sub` via student_scope; query username/student_id are ignored.
"""
from fastapi import APIRouter, Depends, HTTPException, Query

from schemas.student import StudentProfileUpdate
from services import alignment_service as m3
from services import trend_service as trends
from services import student_service as stu
from services.auth_service import ROLE_STUDENT, log_audit, student_scope

router = APIRouter(
    prefix="/student",
    tags=["Student — Alignment"],
)


@router.get("/profile")  # /student/profile
def profile(user: dict = Depends(student_scope), username: str | None = Query(None), student_id: str | None = Query(None)):
    try:
        return stu.profile(user)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.patch("/profile")  # /student/profile
def update_profile(body: StudentProfileUpdate, user: dict = Depends(student_scope)):
    """A student edits their own name, e-mail, phone or home region. STUDENT
    only: ADMIN passes student_scope to view the demo student, but must not
    rewrite that student's record from the admin account. Audited."""
    if user.get("role") != ROLE_STUDENT:
        raise HTTPException(status_code=403, detail="Only a student can edit their own profile.")
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Nothing to update.")
    try:
        written = stu.update_profile(user["username"], changes)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    log_audit(user, "student_profile_update", user["username"], {"fields": written})
    return stu.profile(student_scope(user))


@router.get("/labour-outlook")  # /student/labour-outlook
def labour_outlook(user: dict = Depends(student_scope), field: str | None = Query(None)):
    try:
        return stu.labour_outlook(field or user.get("field"), horizons=(3, 5))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/demand-comparison")  # /student/demand-comparison
def demand_comparison(user: dict = Depends(student_scope)):
    try:
        return stu.demand_comparison(user.get("field"))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/field-alignment")  # /student/field-alignment
def field_alignment(horizon: int = Query(1, ge=1, le=5), user: dict = Depends(student_scope)):
    try:
        payload = m3.field_alignment(horizon=horizon)
        field = user.get("field")
        payload["field"] = field
        for row in payload.get("rows") or []:
            row["is_own_field"] = bool(field) and str(row.get("field")) == str(field)
        return payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/supply-demand-gap")  # /student/supply-demand-gap
def supply_demand_gap(horizon: int = Query(1, ge=1, le=5), user: dict = Depends(student_scope)):
    try:
        df = m3.gap(horizon=horizon, group=("field", "period"))
        field = user.get("field")
        trend = trends.enrolment_trend(("field",))
        rows = trends.attach(m3.as_records(df), trend, ("field",))
        for row in rows:
            row["is_own_field"] = bool(field) and str(row.get("field")) == str(field)
        return {"n": int(len(rows)), "field": field, "rows": rows}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/study-options")  # /student/study-options
def study_options(
    stream: str = Query(..., pattern="^(natural|social)$"),
    score_pct: float = Query(..., ge=0, le=100),
    region: str | None = Query(None, max_length=64),
    interest: str | None = Query(None, max_length=80),
    female: bool = Query(False),
    user: dict = Depends(student_scope),
):
    """What should I study? Departments open to an exam score and stream, ranked with published weights."""
    try:
        return stu.study_options(stream, score_pct, region or None, interest or None, female)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/alternatives")  # /student/alternatives
def alternatives(
    current_field: str | None = Query(None),
    horizon: int = Query(1, ge=1, le=5),
    user: dict = Depends(student_scope),
):
    try:
        return m3.alternatives(current_field=current_field or user.get("field"), horizon=horizon)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/skill-gaps")  # /student/skill-gaps
def skill_gaps(horizon: int = Query(1, ge=1, le=5), user: dict = Depends(student_scope)):
    try:
        return m3.skill_gaps(horizon=horizon)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/pathways")  # /student/pathways
def pathways(user: dict = Depends(student_scope)):
    try:
        return m3.pathway_graph()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/pathway-estimate")  # /student/pathway-estimate
def pathway_estimate(
    program: str = Query(..., max_length=120),
    stream: str | None = Query(None, pattern="^(natural|social)$"),
    exam_score: float | None = Query(None, ge=0, le=100),
    gpa: float | None = Query(None, ge=0, le=4),
    user: dict = Depends(student_scope),
):
    """Which job a programme leads to, how likely and how soon, for a grade.
    Exam score (percent) or GPA (0-4); the exam score is used when both are
    given. Simulated estimate with the method stated in the payload."""
    try:
        return stu.pathway_estimate(program, stream, exam_score, gpa)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/opportunities")  # /student/opportunities
def opportunities(user: dict = Depends(student_scope)):
    try:
        return stu.opportunities(user.get("field"), user.get("program"))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
