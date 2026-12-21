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
    image_url: str = ""
    complaint_text: str
    model_source: str
    is_demo: bool
    created_at: datetime
    updated_at: datetime


class ReportPatch(BaseModel):
    status: Status | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = None
    area: str | None = Field(default=None, max_length=120)


class PredictionOut(BaseModel):
    category: str
    confidence: float
    severity: int
    model_source: str
    probabilities: dict[str, float]
    evidence: list[str]
