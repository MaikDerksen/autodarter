"""Boards with wider double / treble rings (0.5): measure the rings, score with them.

Bug reports from a real board: T20, T5, T7 were scored as singles at 98.6 to 98.9 mm and a D8 as a miss at
170.1 mm. The images showed the reason: that board's treble starts at 96.2 mm and its double at 159.5 mm
(11 mm wide rings instead of 8 mm).
Run: python -m pytest board/tests -q
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from autodarter_board import geometry as g  # noqa: E402
from autodarter_board import sim as simmod  # noqa: E402
from autodarter_board.config import Settings  # noqa: E402
from autodarter_board.detector import Detector  # noqa: E402
from autodarter_board.rings import measure_rings  # noqa: E402
from autodarter_board.sim import SimWorld  # noqa: E402
from tests.test_shadows import darts, run  # noqa: E402

WIDE = {"tripleInner": 96.2, "tripleOuter": 107.3, "doubleInner": 159.5, "doubleOuter": 170.2}


def wide_world(seed: int) -> SimWorld:
    """A simulated board whose double / treble rings are drawn wider (like the board of the reports)."""
    keep = (g.TRIPLE_INNER, g.TRIPLE_OUTER, g.DOUBLE_INNER, g.DOUBLE_OUTER)
    g.TRIPLE_INNER, g.TRIPLE_OUTER, g.DOUBLE_INNER, g.DOUBLE_OUTER = WIDE["tripleInner"], WIDE["tripleOuter"], WIDE["doubleInner"], WIDE["doubleOuter"]
    try:
        if hasattr(simmod, "_TEXTURE"):
            simmod._TEXTURE = None
        world = SimWorld(cameras=3, seed=seed)
    finally:
        g.TRIPLE_INNER, g.TRIPLE_OUTER, g.DOUBLE_INNER, g.DOUBLE_OUTER = keep
        if hasattr(simmod, "_TEXTURE"):
            simmod._TEXTURE = None
    return world


def detector(world: SimWorld, settings: Settings | None = None) -> Detector:
    det = Detector(settings or Settings())
    for i in range(3):
        det.set_calibration(i, world.calibration(i))
    run(world, det, [], before=4, after=0)  # empty board images
    return det


def test_standard_board_measures_standard():
    world = SimWorld(cameras=3, seed=41)
    res = measure_rings(detector(world))
    assert res["ok"], res
    for k, v in res["rings"].items():
        assert abs(v - getattr(g, {"tripleInner": "TRIPLE_INNER", "tripleOuter": "TRIPLE_OUTER", "doubleInner": "DOUBLE_INNER", "doubleOuter": "DOUBLE_OUTER"}[k])) < 0.8, res
    assert "Standard" in res["message"]


def test_wide_rings_are_measured():
    world = wide_world(42)
    res = measure_rings(detector(world))
    assert res["ok"], res
    for k, v in WIDE.items():
        assert abs(res["rings"][k] - v) < 0.8, (k, res)
    assert "weicht" in res["message"]


def test_scoring_with_measured_rings():
    # standard radii: 98 mm is a single, with the measured rings of the wide board a triple
    assert g.score(0, 98.0) == (20, 1)
    assert g.score(0, 98.0, WIDE) == (20, 3)
    assert g.score(0, 160.5, WIDE) == (20, 2)
    assert g.score(0, 170.1, WIDE) == (20, 2)
    assert g.score(0, 170.1) == (0, 0)
    assert g.score(0, 98.0, {"tripleInner": 1}) == (20, 1)  # implausible -> standard


def test_detector_scores_a_dart_in_the_wide_treble():
    world = wide_world(43)
    s = Settings()
    s.update({"rings": WIDE})
    det = detector(world, s)
    x, y = 0.0, 97.8  # inside the wide treble of the 20, outside the standard one
    world.throw(x, y)
    found = darts(run(world, det, [], before=0, after=10))
    assert len(found) == 1, found
    d = found[0]
    assert math.hypot(d["x"] - x, d["y"] - y) < 1.5, d
    assert (d["seg"]["number"], d["seg"]["multiplier"]) == (20, 3), d
