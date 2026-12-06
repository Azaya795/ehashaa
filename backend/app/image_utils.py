"""
Image helpers (Member 4 - AI / Computer Vision).

IMPORTANT: an uploaded image has no real-world scale. We NEVER guess meters
from pixels. The user must calibrate: click two points and type the real
distance between them.
"""
import math

import cv2
import numpy as np
from shapely.geometry import Polygon


UNREADABLE = "Зургийг таньж чадсангүй. Илүү чанартай зураг оруулаад дахин уншуулна уу."


def meters_per_pixel(p1, p2, distance_m):
    pixel_dist = math.dist(p1, p2)
    if pixel_dist < 5:
        raise ValueError("Масштабын хоёр цэг хэт ойр байна. Зай нь мэдэгдэх хол хоёр цэг сонгоно уу.")
    return distance_m / pixel_dist


def pixels_to_meters(points, scale):
    """Multiply every pixel coordinate by the scale (meters per pixel)."""
    return [[p[0] * scale, p[1] * scale] for p in points]


def _rings(mask, max_points, *, dark=False):
    h, w = mask.shape
    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hierarchy is None:
        return []
    rings = []
    for contour, (_, _, child, parent) in zip(contours, hierarchy[0]):
        # A thin printed outline encloses a hole; a filled rectangle on its own is often a title or a frame.
        if parent < 0 and child < 0:
            continue
        x, y, bw, bh = cv2.boundingRect(contour)
        margin = max(3, min(w, h) * (.012 if dark else .005))
        if min(x, y, w - x - bw, h - y - bh) < margin or min(bw, bh) < 28:
            continue
        area = cv2.contourArea(contour)
        if not .012 * w * h < area < (.58 if dark else .88) * w * h or area < .21 * bw * bh:
            continue
        perimeter = cv2.arcLength(contour, True)
        approx = cv2.approxPolyDP(contour, max(2, .008 * perimeter), True).reshape(-1, 2)
        if len(approx) < 3 or len(approx) > max_points:
            continue
        ring = Polygon(approx)
        if ring.is_valid and abs(ring.area - area) < .14 * area:
            rings.append((ring, approx))
    return rings


def detect_boundary(image_bytes, max_points=24):
    """Suggest a single closed parcel outline on a plan, in original image pixels."""
    data = np.frombuffer(image_bytes, dtype=np.uint8)
    if not data.size:
        raise ValueError(UNREADABLE)
    # Match the browser's EXIF orientation for the overlay and calibration.
    try:
        img = cv2.imdecode(data, cv2.IMREAD_COLOR)
    except cv2.error as exc:
        raise ValueError(UNREADABLE) from exc
    if img is None or min(img.shape[:2]) < 120:
        raise ValueError(UNREADABLE)
    h, w = img.shape[:2]
    scale = min(1, 1650 / max(w, h))
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    hue, saturation, value = cv2.split(cv2.cvtColor(img, cv2.COLOR_BGR2HSV))
    if np.mean(saturation > 85) > .15 and np.median(gray) < 177:
        raise ValueError(UNREADABLE)
    # Blue or red centerlines are common on cadastral exports. Look for a closed
    # shape before falling back to dark outlines on high-key line drawings.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    colored = ((hue >= 87) & (hue <= 126) & (saturation >= 22) & (value < 212)) | (
        ((hue <= 9) | (hue >= 169)) & (saturation >= 71) & (value > 85))
    mask = cv2.morphologyEx(colored.astype(np.uint8) * 255, cv2.MORPH_CLOSE, kernel)
    rings = _rings(mask, max_points)
    if not rings and np.mean(saturation > 85) < .12:
        threshold = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 13)
        mask = cv2.morphologyEx(threshold, cv2.MORPH_CLOSE, kernel)
        rings = _rings(mask, max_points, dark=True)
    rings.sort(key=lambda candidate: candidate[0].area, reverse=True)
    if not rings:
        raise ValueError(UNREADABLE)
    best, approx = rings[0]
    if any(ring.area > .32 * best.area and best.intersection(ring).area < .82 * ring.area for ring, _ in rings[1:]):
        raise ValueError("Хэд хэдэн талбар илэрлээ. Өөрийн талбарын хилийг гараар тэмдэглэнэ үү.")

    def original(vertices):
        return [[float(x / scale), float(y / scale)] for x, y in vertices]

    alternatives = []
    for ring, candidate in rings[1:]:
        shared = best.intersection(ring).area
        iou = shared / (ring.area + best.area - shared)
        if .72 <= iou < .94 and len(candidate) < len(approx):
            alternatives = [original(candidate), original(approx)]
            break
    return {"points": original(approx) if not alternatives else [], "alternatives": alternatives,
            "image_width": w, "image_height": h}
