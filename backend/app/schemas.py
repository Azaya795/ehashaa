"""
API contract (data formats) shared by the whole team.

COORDINATE RULE (everyone follows this):
  - All lengths are in METERS.
  - Origin (0, 0) is the TOP-LEFT corner; x grows to the right, y grows DOWN
    (same as SVG and images).
  - The TOP side of the plot (small y) is treated as the STREET side.
"""
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

Point = List[float]  # [x, y]
ObjectType = Literal["house", "garage", "parking", "green"]


class ObjectRequest(BaseModel):
    type: ObjectType
    width: float = Field(gt=0, le=200, description="meters (x direction)")
    length: float = Field(gt=0, le=200, description="meters (y direction)")


class GenerateRequest(BaseModel):
    boundary: List[Point] = Field(min_length=3)
    objects: List[ObjectRequest] = Field(min_length=1)
    min_spacing: float = Field(default=2.0, ge=0, le=20)
    setback: float = Field(default=1.5, ge=0, le=20)


class RectangleRequest(BaseModel):
    width: float = Field(gt=0, le=1000)
    length: float = Field(gt=0, le=1000)


class PixelBoundaryRequest(BaseModel):
    points: List[Point] = Field(min_length=3, description="pixel coordinates")
    calibration_p1: Point
    calibration_p2: Point
    calibration_distance_m: float = Field(gt=0, description="real distance between p1 and p2")


class PlacedObject(BaseModel):
    type: ObjectType
    width: float
    length: float
    placed: bool
    polygon: Optional[List[Point]] = None
    rotated: bool = False
    note: str = ""


class Explanation(BaseModel):
    text: str
    source: Literal["gemini", "template"]


class Layout(BaseModel):
    id: str
    strategy: str
    strategy_label: str
    objects: List[PlacedObject]
    metrics: dict
    rule_score: float
    ml_score: Optional[float] = None
    rank: int = 0
    explanation: Optional[Explanation] = None


class GenerateResponse(BaseModel):
    land_area: float
    boundary: List[Point]
    layouts: List[Layout]
    ranking_method: Literal["ml_model", "rule_based"]
    ranking_note: str
