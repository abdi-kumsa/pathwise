"""M1.C8 — Institutional capacity and quality."""
SPEC_IDS = ("M1.C8.V1", "M1.C8.V2", "M1.C8.V3", "M1.C8.V4", "M1.C8.V5", "M1.C8.V6", "M1.C8.V7", "M1.C8.V8", "M1.C8.V9")
COLUMNS = (
    "faculty_student_ratio",
    "laboratory_count",
    "classroom_count",
    "accreditation_status",
    "program_quality_index",
    "academic_staff_count",
    "dormitory_beds",
    "international_programme_count",
    "international_student_count",
)
TABLE = "institution_capacity"


def frame():
    from . import _load
    return _load.load(TABLE, COLUMNS)
