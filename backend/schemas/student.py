"""Student self-service profile edit (December 2026 review, S1)."""
from typing import Optional

from pydantic import BaseModel, Field

# Ethiopian numbers are +251 9x xxx xxxx or 09xx xxx xxx; spaces and dashes are
# allowed so a number can be typed the way it is written on a card.
PHONE_PATTERN = r"^\+?[0-9][0-9 \-]{6,30}$"
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class StudentProfileUpdate(BaseModel):
    """Fields a student may change on their own record. Everything else on the
    profile (student ID, programme, institution, year of entry) comes from the
    registrar and is read-only here. Every field is optional: this is a PATCH."""
    display_name: Optional[str] = Field(None, min_length=2, max_length=120, description="Full name")
    email:        Optional[str] = Field(None, max_length=160, pattern=EMAIL_PATTERN)
    phone:        Optional[str] = Field(None, max_length=32, pattern=PHONE_PATTERN)
    home_region:  Optional[str] = Field(None, max_length=64)
