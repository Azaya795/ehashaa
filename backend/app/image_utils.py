"""
Image helpers (Member 4 - AI / Computer Vision).

IMPORTANT: an uploaded image has no real-world scale. We NEVER guess meters
from pixels. The user must calibrate: click two points and type the real
distance between them.
"""
import math

import cv2
import numpy as np


def meters_per_pixel(p1, p2, distance_m):
    pixel_dist = math.dist(p1, p2)
    if pixel_dist < 5:
        raise ValueError("Calibration points are too close together. Pick two points far apart.")
    return distance_m / pixel_dist


def pixels_to_meters(points, scale):
    """Multiply every pixel coordinate by the scale (meters per pixel)."""
    return [[p[0] * scale, p[1] * scale] for p in points]


def detect_boundary(image_bytes, max_points=12):
    """
    SUGGEST a boundary from an image using OpenCV (pixel coordinates).

    Steps: grayscale -> blur -> threshold (dark lines) -> find contours ->
    take the largest closed shape -> simplify to a few corner points.
    Works on clean, simple drawings. On real scanned maps it often fails,
    so the user can always edit or redraw the points by hand.
    """
    data = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Could not read the image. Use a JPG or PNG file.")
    h, w = img.shape[:2]

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, mask = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8), iterations=2)

    contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    # Ignore tiny shapes and the shape that is the whole image frame.
    candidates = [
        c for c in contours
        if 0.05 * w * h < cv2.contourArea(c) < 0.95 * w * h
    ]
    if not candidates:
        raise ValueError("No clear plot boundary found. Please draw the boundary manually.")

    largest = max(candidates, key=cv2.contourArea)
    hull = cv2.convexHull(largest) if len(largest) > 200 else largest
    epsilon = 0.01 * cv2.arcLength(hull, True)
    approx = cv2.approxPolyDP(hull, epsilon, True)
    while len(approx) > max_points:
        epsilon *= 1.5
        approx = cv2.approxPolyDP(hull, epsilon, True)

    points = [[float(p[0][0]), float(p[0][1])] for p in approx]
    return {"points": points, "image_width": w, "image_height": h}
