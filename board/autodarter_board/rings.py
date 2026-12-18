"""Measure the double and treble rings of the real board in the camera images.

Many boards are not built to the standard: wider double / treble rings are common (e.g. 96 to 107 mm
instead of 99 to 107 mm). With the standard radii a dart in the inner part of such a ring is scored as a
single. Through each camera's calibration the image of the empty board is sampled along many radial rays;
where the ring wires are, the brightness changes most (averaged over all rays). The rings are the median
over the cameras.
"""
from __future__ import annotations

import math

import cv2
import numpy as np

from .geometry import DOUBLE_INNER, DOUBLE_OUTER, TRIPLE_INNER, TRIPLE_OUTER, valid_rings

# search ranges (mm): far enough for unusual boards, never reaching another ring
WINDOWS = {
    "tripleInner": (90.0, 102.0),
    "tripleOuter": (103.0, 111.0),
    "doubleInner": (153.0, 166.0),
    "doubleOuter": (165.5, 175.0),
}
STANDARD = {"tripleInner": TRIPLE_INNER, "tripleOuter": TRIPLE_OUTER, "doubleInner": DOUBLE_INNER, "doubleOuter": DOUBLE_OUTER}
STEP = 0.1  # mm along the ray
MIN_PX_PER_MM = 0.9  # rays the camera sees too flat are left out
MIN_RAYS = 20
MAX_SPREAD = 2.0  # mm between the cameras


def _rays() -> list[float]:
    # between the sector wires (which run radially at every 18 deg + 9 deg)
    return [90 - k * 18 + d for k in range(20) for d in (-5.5, -3.0, -1.0, 1.0, 3.0, 5.5)]


def _edge(gray: np.ndarray, H: np.ndarray, lo: float, hi: float) -> tuple[float | None, int]:
    """Radius of the strongest circular edge between lo and hi (mm) and the number of rays used."""
    radii = np.arange(lo - 1.0, hi + 1.0, STEP)
    acc = np.zeros(len(radii))
    used = 0
    h, w = gray.shape
    for a in _rays():
        t = math.radians(a)
        pts = np.column_stack([radii * math.cos(t), radii * math.sin(t), np.ones(len(radii))]) @ H.T
        px = pts[:, :2] / pts[:, 2:3]
        if (pts[:, 2] <= 0).any() or (px < 2).any() or (px[:, 0] > w - 3).any() or (px[:, 1] > h - 3).any():
            continue
        if np.linalg.norm(np.diff(px, axis=0), axis=1).mean() / STEP < MIN_PX_PER_MM:
            continue
        vals = cv2.remap(gray, px[:, 0].astype(np.float32).reshape(1, -1), px[:, 1].astype(np.float32).reshape(1, -1), cv2.INTER_LINEAR)[0]
        prof = cv2.GaussianBlur(vals.astype(np.float64).reshape(1, -1), (5, 1), 0)[0]
        g = np.abs(np.gradient(prof))
        acc += g / (g.max() + 1e-6)
        used += 1
    if used < MIN_RAYS:
        return None, used
    inside = (radii >= lo) & (radii <= hi)
    i = int(np.argmax(np.where(inside, acc, -1)))
    if 0 < i < len(acc) - 1:
        a, b, c = acc[i - 1], acc[i], acc[i + 1]
        den = a - 2 * b + c
        return float(radii[i] + (0.5 * (a - c) / den if den else 0.0) * STEP), used
    return float(radii[i]), used


def measure_rings(detector) -> dict:
    """Proposal for the ring radii of this board (see RingMeasurement in the app)."""
    with detector._lock:
        cams = [(i, c, c.empty_full if c.empty_full is not None else c.ref_full) for i, c in detector.cams.items() if not c.mirrored]
    per_cam: dict[str, dict] = {}
    for idx, cam, img in cams:
        if img is None or cam.Hf is None:
            continue
        found = {}
        for key, (lo, hi) in WINDOWS.items():
            r, _ = _edge(img, cam.Hf, lo, hi)
            if r is not None:
                found[key] = round(r, 2)
        if found:
            per_cam[str(idx)] = found
    if not per_cam:
        return {"ok": False, "rings": None, "spread": {}, "perCamera": {}, "message": "Keine kalibrierte Kamera mit Bild – erst kalibrieren."}
    rings, spread = {}, {}
    for key in WINDOWS:
        vals = [c[key] for c in per_cam.values() if key in c]
        if not vals:
            continue
        rings[key] = round(float(np.median(vals)), 1)
        spread[key] = round(float(max(vals) - min(vals)), 2)
    complete = len(rings) == len(WINDOWS) and valid_rings(rings)
    cams_ok = sum(1 for c in per_cam.values() if len(c) == len(WINDOWS))
    agree = all(v <= MAX_SPREAD for v in spread.values())
    ok = complete and agree and (cams_ok >= 2 or len(detector.cams) == 1)
    if ok:
        diff = max(abs(rings[k] - STANDARD[k]) for k in WINDOWS)
        message = (
            "Das Board entspricht den Standardmaßen."
            if diff < 0.8
            else f"Das Board weicht vom Standard ab (bis {diff:.1f} mm) – mit den gemessenen Ringen werden Doubles und Triples richtig gewertet."
        )
    elif not agree:
        message = "Die Kameras messen unterschiedliche Ringe – bitte erst alle Kameras neu kalibrieren."
    else:
        message = "Die Ringe waren nicht in allen Kameras gut zu sehen – Licht an und Board frei von Darts?"
    return {"ok": ok, "rings": rings if complete else None, "spread": spread, "perCamera": per_cam, "message": message}
