"""
Draws SAMPLE cadastral-style images for testing (Member 4).
These are synthetic drawings, NOT real cadastral maps.
Each image includes a scale bar, so the user can calibrate with it.

Run from the project root:
    backend/.venv/bin/python data/sample_images/make_sample_images.py      (Mac)
    backend\\.venv\\Scripts\\python data\\sample_images\\make_sample_images.py  (Windows)
"""
from pathlib import Path

import cv2
import numpy as np

OUT = Path(__file__).resolve().parent
PX_PER_M = 15  # 1 meter = 15 pixels in these drawings

PLOTS = {
    "sample_rectangle_20x30.png": [[0, 0], [20, 0], [20, 30], [0, 30]],
    "sample_l_shape.png": [[0, 0], [30, 0], [30, 18], [16, 18], [16, 34], [0, 34]],
    "sample_trapezoid.png": [[0, 0], [28, 0], [22, 32], [0, 32]],
}


def draw(name, boundary_m):
    margin = 80
    w = int(max(p[0] for p in boundary_m) * PX_PER_M) + 2 * margin
    h = int(max(p[1] for p in boundary_m) * PX_PER_M) + 2 * margin + 60
    img = np.full((h, w, 3), 255, np.uint8)

    # light background grid, like a map
    for x in range(0, w, 30):
        cv2.line(img, (x, 0), (x, h), (235, 235, 235), 1)
    for y in range(0, h, 30):
        cv2.line(img, (0, y), (w, y), (235, 235, 235), 1)

    pts = np.array([[margin + x * PX_PER_M, margin + y * PX_PER_M] for x, y in boundary_m], np.int32)
    cv2.fillPoly(img, [pts], (220, 240, 220))
    cv2.polylines(img, [pts], True, (0, 0, 0), 4)
    cv2.putText(img, "STREET", (margin, margin - 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 200), 2)

    # 10 m scale bar
    y = h - 40
    x0, x1 = margin, margin + 10 * PX_PER_M
    cv2.line(img, (x0, y), (x1, y), (0, 0, 0), 3)
    cv2.line(img, (x0, y - 8), (x0, y + 8), (0, 0, 0), 2)
    cv2.line(img, (x1, y - 8), (x1, y + 8), (0, 0, 0), 2)
    cv2.putText(img, "10 m", (x1 + 10, y + 6), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)
    cv2.putText(img, "SAMPLE - not a real cadastral map", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (120, 120, 120), 1)

    cv2.imwrite(str(OUT / name), img)
    print("saved", OUT / name)


if __name__ == "__main__":
    for name, boundary in PLOTS.items():
        draw(name, boundary)
