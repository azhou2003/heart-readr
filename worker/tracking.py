"""Translation tracking for one reading region on upright source frames."""

from fractions import Fraction

import cv2
import numpy as np


class RegionTracker:
    def __init__(self, image, box, reference_time):
        self.reference_box = self.box = tuple(box)
        self.reference_time = reference_time
        self.acquired = False
        self.first_blank = None
        self.blank_samples = 0
        self.misses = 0

        left, top, right, bottom = box
        width, height = right - left, bottom - top
        pad_x, pad_y = min(80, max(12, width // 3)), min(80, max(12, height // 2))
        x, y = max(0, left - pad_x), max(0, top - pad_y)
        end_x, end_y = min(image.width, right + pad_x), min(image.height, bottom + pad_y)
        template = np.asarray(image.crop((x, y, end_x, end_y)).convert("L"))
        mask = np.ones(template.shape, dtype=np.uint8)
        mask[top - y:bottom - y, left - x:right - x] = 0
        # Follow stable detail around the reading instead of treating changing digits
        # as lost. If no surrounding detail is visible, require a stronger match.
        context = template[mask != 0]
        if context.size and context.std() >= 7:
            self.template, self.mask = template, mask
            self.offset = (left - x, top - y)
            self.minimum = .80
        else:
            self.template = np.asarray(image.crop(box).convert("L"))
            self.mask = None
            self.offset = (0, 0)
            self.minimum = .92
        if self.template.std() < 7:
            raise ValueError("Choose a reference frame with a clear reading and visible display detail.")

    def locate(self, image, stamp):
        if stamp == self.reference_time:
            return self._located(self.reference_box)

        left, top, right, bottom = self.box
        height, width = self.template.shape
        dx, dy = self.offset
        radius = min(360, max(48, max(right - left, bottom - top) // 2) * (1 + self.misses))
        x = max(0, left - dx - radius)
        y = max(0, top - dy - radius)
        end_x = min(image.width, left - dx + width + radius)
        end_y = min(image.height, top - dy + height + radius)
        search = np.asarray(image.crop((x, y, end_x, end_y)).convert("L"))
        scores = cv2.matchTemplate(search, self.template, cv2.TM_CCOEFF_NORMED, mask=self.mask)
        scores[~np.isfinite(scores)] = -1
        _, score, _, (match_x, match_y) = cv2.minMaxLoc(scores)
        # Discount the same peak and reject competing placements.
        scores[max(0, match_y - 4):match_y + 5, max(0, match_x - 4):match_x + 5] = -1
        if score < self.minimum or score - float(scores.max()) < .04:
            self.misses += 1
            return None
        new_left, new_top = x + match_x + dx, y + match_y + dy
        return self._located((new_left, new_top, new_left + right - left, new_top + bottom - top))

    def _located(self, box):
        self.box = box
        self.misses = 0
        return box

    def snapshot(self):
        return {"box": self.box, "acquired": self.acquired, "misses": self.misses,
                "firstBlank": str(self.first_blank) if self.first_blank is not None else None,
                "blankSamples": self.blank_samples}

    def restore(self, state):
        self.box = tuple(state["box"])
        self.acquired = state["acquired"]
        self.misses = state["misses"]
        self.first_blank = None if state["firstBlank"] is None else Fraction(state["firstBlank"])
        self.blank_samples = state["blankSamples"]

    def lost(self, stamp: Fraction, located: bool, text_detected: bool) -> bool:
        # A later reference must not turn an empty lead-in into a pause.
        if stamp < self.reference_time:
            return False
        if located:
            self.acquired = True
        if not self.acquired or text_detected:
            self.first_blank = None
            self.blank_samples = 0
            return False
        if self.first_blank is None:
            self.first_blank = stamp
        self.blank_samples += 1
        return self.blank_samples >= 3 and stamp - self.first_blank >= 5
