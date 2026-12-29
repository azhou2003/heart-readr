import unittest
from fractions import Fraction

from PIL import Image, ImageDraw, ImageFont

from worker.tracking import RegionTracker


def display_frame(x, y, value):
    image = Image.new("RGB", (320, 180), "#31363c")
    if value is None:
        return image, None
    draw = ImageDraw.Draw(image)
    draw.rectangle((x, y, x + 123, y + 72), fill="#121312", outline="#ddd7bb", width=3)
    draw.rectangle((x + 5, y + 5, x + 20, y + 11), fill="#f4b647")
    draw.rectangle((x + 98, y + 62, x + 113, y + 66), fill="#80e6ba")
    draw.text((x + 23, y + 12), value, font=ImageFont.load_default(size=38), fill="white")
    return image, (x + 8, y + 14, x + 116, y + 60)


class TrackingTests(unittest.TestCase):
    def test_matches_translated_display_with_changed_digits_and_reacquires(self):
        image, box = display_frame(60, 50, "123")
        tracker = RegionTracker(image, box, Fraction(2))
        moved, moved_box = display_frame(80, 43, "456")
        self.assertEqual(tracker.locate(moved, Fraction(1)), moved_box)
        self.assertEqual(tracker.locate(image, Fraction(2)), box)
        hidden, _ = display_frame(60, 50, None)
        self.assertIsNone(tracker.locate(hidden, Fraction(3)))
        moved_again, moved_box = display_frame(104, 44, "789")
        self.assertEqual(tracker.locate(moved_again, Fraction(4)), moved_box)

    def test_narrow_region_can_follow_a_sudden_shift(self):
        image, _ = display_frame(60, 50, "123")
        box = (77, 64, 150, 110)
        tracker = RegionTracker(image, box, Fraction(0))
        moved, _ = display_frame(103, 50, "123")
        self.assertEqual(tracker.locate(moved, Fraction(1)), (120, 64, 193, 110))

    def test_pause_only_after_acquisition_and_both_loss_thresholds(self):
        image, box = display_frame(60, 50, "123")
        tracker = RegionTracker(image, box, Fraction(10))
        self.assertFalse(tracker.lost(Fraction(0), True, True))
        for stamp in (1, 4, 9, 10, 16):
            self.assertFalse(tracker.lost(Fraction(stamp), False, False))
        self.assertFalse(tracker.lost(Fraction(17), True, True))
        for stamp in (18, 19, 20, 22):
            self.assertFalse(tracker.lost(Fraction(stamp), False, False))
        self.assertFalse(tracker.lost(Fraction(23), False, True))  # any detected text breaks the streak
        self.assertFalse(tracker.lost(Fraction(24), False, False))
        self.assertFalse(tracker.lost(Fraction(30), False, False))  # six seconds, only two samples
        self.assertTrue(tracker.lost(Fraction(31), False, False))

    def test_partial_occlusion_does_not_trigger_a_pause_when_text_returns(self):
        image, box = display_frame(60, 50, "123")
        tracker = RegionTracker(image, box, Fraction(0))
        self.assertFalse(tracker.lost(Fraction(0), True, True))
        for stamp in (1, 2, 3, 4, 5):
            self.assertFalse(tracker.lost(Fraction(stamp), False, False))
        self.assertFalse(tracker.lost(Fraction(6), True, True))
        for stamp in (7, 8, 9, 10, 11):
            self.assertFalse(tracker.lost(Fraction(stamp), False, False))
        self.assertTrue(tracker.lost(Fraction(12), False, False))
