"""
API contract (data formats) shared by the whole team.

COORDINATE RULE (everyone follows this):
  - All lengths are in METERS.
  - Origin (0, 0) is the TOP-LEFT corner; x grows to the right, y grows DOWN
    (same as SVG and images). North is UP.
  - The street can be on any side: street_side = top | bottom | left | right.
"""
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field

Point = List[float]  # [x, y]
ObjectType = Literal["house", "garage", "parking", "green", "ger", "greenhouse", "toilet"]
Source = Literal["claude", "gemini", "template"]


class ObjectRequest(BaseModel):
    type: ObjectType
    width: float = Field(gt=0, le=200, description="meters (x direction)")
    length: float = Field(gt=0, le=200, description="meters (y direction)")


class GenerateRequest(BaseModel):
    boundary: List[Point] = Field(min_length=3)
    objects: List[ObjectRequest] = Field(min_length=1)
    rules_mode: Literal["standard", "custom"] = "standard"
    street_side: Literal["top", "bottom", "left", "right"] = "top"
    street_kind: Literal["street", "access"] = "street"
    min_spacing: float = Field(default=2.0, ge=0, le=20)
    setback: float = Field(default=1.5, ge=0, le=20, description="custom mode only")
    gate_hint: Optional[tuple[float, float]] = None


class FitRequest(GenerateRequest):
    objects: List[ObjectRequest] = Field(default_factory=list)


class RectangleRequest(BaseModel):
    width: float = Field(gt=0, le=1000)
    length: float = Field(gt=0, le=1000)


class CadastralRequest(BaseModel):
    epsg: Literal[4326, 32645, 32646, 32647, 32648, 32649, 32650] = 32647
    corners: List[tuple[float, float]] = Field(min_length=3, max_length=100)
    printed_area: Optional[float] = Field(default=None, gt=0)


class PixelBoundaryRequest(BaseModel):
    points: List[Point] = Field(min_length=3, description="pixel coordinates")
    calibration_p1: Point
    calibration_p2: Point
    calibration_distance_m: float = Field(gt=0, description="real distance between p1 and p2")


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)


class PlacedObject(BaseModel):
    type: ObjectType
    width: float
    length: float
    placed: bool
    polygon: Optional[List[Point]] = None
    rotated: bool = False
    rotation_deg: float = Field(default=0.0, description="Clockwise angle of the display frame from the map's x-axis")
    note: str = ""


class ComplianceItem(BaseModel):
    rule_id: str
    title: str
    source: str
    status: Literal["pass", "fail", "info", "not_checked"]
    requirement: str
    actual: str


class Explanation(BaseModel):
    text: str
    source: Source
    pros: List[str] = []
    cons: List[str] = []
    suggestions: List[str] = []
    rules: List[str] = []


class Overall(BaseModel):
    text: str
    source: Source


class Layout(BaseModel):
    id: str
    strategy: str
    strategy_label: str
    objects: List[PlacedObject]
    metrics: dict
    compliance: List[ComplianceItem]
    compliance_summary: Dict[str, int]
    rule_score: float
    ml_score: Optional[float] = None
    rank: int = 0
    explanation: Optional[Explanation] = None


class GenerateResponse(BaseModel):
    land_area: float
    boundary: List[Point]
    street_side: str
    rules_mode: str
    buildable_zones: Dict[str, List[List[Point]]]
    assumptions: List[str]
    layouts: List[Layout]
    overall: Overall
    ranking_method: Literal["ml_model", "rule_based"]
    ranking_note: str
    entrances: dict = Field(default_factory=dict)
