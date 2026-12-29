from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["pending", "in_progress", "resolved"]


class ReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    description: str
    category: str
    confidence: float
    severity: int
    status: str
    latitude: float | None
    longitude: float | None
    area: str
    ward: str = ""
    image_url: str = ""
    complaint_text: str
    model_source: str
    is_demo: bool
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None = None
    priority_score: float = 0.0
    age_hours: float = 0.0
    sla_hours: int = 168
    is_overdue: bool = False
    duplicate_count: int = 0
    possible_duplicate_ids: list[int] = []
    reporter_name: str = ""
    support_count: int = 0
    comment_count: int = 0
    supported_by_me: bool = False
    distance_m: float | None = None


class SupportIn(BaseModel):
    device_token: str = Field(min_length=8, max_length=80)


class SupportOut(BaseModel):
    report_id: int
    support_count: int
    supported_by_me: bool


class CommentIn(BaseModel):
    author_name: str = Field(default="Citizen", max_length=80)
    body: str = Field(min_length=1, max_length=500)


class CommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    report_id: int
    author_name: str
    body: str
    created_at: datetime


class ReportPatch(BaseModel):
    status: Status | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    area: str | None = Field(default=None, max_length=120)
    ward: str | None = Field(default=None, max_length=80)
    note: str | None = Field(default=None, max_length=300)


class ImageQuality(BaseModel):
    width: int
    height: int
    brightness: float
    blur_score: float
    warnings: list[str] = []


class PredictionOut(BaseModel):
    category: str
    confidence: float
    severity: int
    model_source: str
    probabilities: dict[str, float]
    evidence: list[str]
    quality: ImageQuality | None = None


class HistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    report_id: int
    from_status: str
    to_status: str
    note: str
    created_at: datetime




class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    identifier: str = Field(min_length=3, max_length=120)  # email or phone
    password: str = Field(min_length=6, max_length=128)


class LoginIn(BaseModel):
    identifier: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    identifier: str
    role: str


class AuthOut(BaseModel):
    token: str
    user: UserOut
