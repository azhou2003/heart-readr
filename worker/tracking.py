"""Translation tracking for one reading region on upright source frames."""

import cv2
import numpy as np


class RegionTracker:
    def __init__(self, image, box, reference_time):
        self.reference_box = self.box = tuple(box)
        self.reference_time = reference_time
        self.misses = 0
        self.acquired = False
        self.clear_reading = False
        self.ambiguous = False

        left, top, right, bottom = box
        width, height = right - left, bottom - top
        pad_x, pad_y = min(80, max(12, width // 3)), min(80, max(12, height // 2))
        # Look farther for a bezel or label before relying on changing digits.
        for scale in (1, 2, 3):
            x, y = max(0, left - scale * pad_x), max(0, top - scale * pad_y)
            end_x = min(image.width, right + scale * pad_x)
            end_y = min(image.height, bottom + scale * pad_y)
            template = np.asarray(image.crop((x, y, end_x, end_y)).convert("L"))
            mask = np.ones(template.shape, dtype=np.uint8)
            mask[top - y:bottom - y, left - x:right - x] = 0
            context = template[mask != 0]
            if not context.size or context.std() < 7:
                continue
            self.template, self.mask = template, mask
            self.offset = (left - x, top - y)
            self.minimum = .80
            break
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
        # Sampling may skip the frame on which the user placed the box.
        if stamp > self.reference_time:
            self.acquired = True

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
        self.ambiguous = score >= self.minimum and score - float(scores.max()) < .04
        if score < self.minimum or self.ambiguous:
            self.misses += 1
            return None
        new_left, new_top = x + match_x + dx, y + match_y + dy
        return self._located((new_left, new_top, new_left + right - left, new_top + bottom - top))

    def confirm_last_box(self, clear):
        # Two consecutive clean OCR passes at an acquired box can sustain
        # a stationary reading. Never use OCR to choose between competing boxes.
        previous = self.clear_reading
        self.clear_reading = clear and self.acquired and not self.ambiguous
        if previous and self.clear_reading:
            self.misses = 0
            return True
        return False

    def _located(self, box):
        self.box = box
        self.misses = 0
        self.acquired = True
        self.clear_reading = False
        return box

    def snapshot(self):
        return {"box": self.box, "misses": self.misses,
                "acquired": self.acquired, "clearReading": self.clear_reading}

    def restore(self, state):
        self.box = tuple(state["box"])
        self.misses = state["misses"]
        self.acquired = state.get("acquired", False)
        self.clear_reading = state.get("clearReading", False)
