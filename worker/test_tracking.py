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
    def test_recovers_after_skipped_reference_and_checkpoint(self):
        image, box = display_frame(60, 50, "123")
        hidden, _ = display_frame(0, 0, None)
        tracker = RegionTracker(image, box, Fraction(2))
        for stamp in (0, 1, 3):
            self.assertIsNone(tracker.locate(hidden, Fraction(stamp)))
            self.assertFalse(tracker.confirm_last_box(True))
        resumed = RegionTracker(image, box, Fraction(2))
        resumed.restore(tracker.snapshot())
        self.assertIsNone(resumed.locate(hidden, Fraction(4)))
        self.assertTrue(resumed.confirm_last_box(True))
        self.assertEqual(resumed.misses, 0)

    def test_competing_displays_cannot_be_confirmed_by_ocr(self):
        image, box = display_frame(30, 50, "123")
        tracker = RegionTracker(image, box, Fraction(0))
        tracker.locate(image, Fraction(0))
        other, _ = display_frame(30, 50, "456")
        pair = Image.new("RGB", (420, 180))
        pair.paste(image, (0, 0))
        pair.paste(other, (210, 0))
        tracker.misses = 4
        for stamp in (1, 2):
            self.assertIsNone(tracker.locate(pair, Fraction(stamp)))
            self.assertTrue(tracker.ambiguous)
            self.assertFalse(tracker.confirm_last_box(True))

    def test_finds_detail_beyond_plain_margin_when_digits_change(self):
        image = Image.new("L", (320, 180))
        draw = ImageDraw.Draw(image)
        draw.rectangle((85, 40, 220, 135), outline=255, width=3)
        box = (120, 70, 180, 105)
        draw.rectangle((125, 75, 130, 100), fill=255)
        tracker = RegionTracker(image, box, Fraction(0))
        draw.rectangle(box, fill=0)
        draw.ellipse((140, 75, 165, 100), fill=255)
        self.assertEqual(tracker.locate(image, Fraction(1)), box)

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

    def test_holds_last_box_through_long_loss_and_resume(self):
        image, box = display_frame(60, 50, "123")
        tracker = RegionTracker(image, box, Fraction(0))
        moved, last_box = display_frame(80, 43, "456")
        self.assertEqual(tracker.locate(moved, Fraction(1)), last_box)
        hidden, _ = display_frame(0, 0, None)
        for stamp in range(2, 15):
            self.assertIsNone(tracker.locate(hidden, Fraction(stamp)))
            self.assertEqual(tracker.box, last_box)
        resumed = RegionTracker(image, box, Fraction(0))
        resumed.restore(tracker.snapshot())
        self.assertEqual(resumed.box, last_box)
        returned, new_box = display_frame(160, 44, "789")
        self.assertEqual(resumed.locate(returned, Fraction(15)), new_box)
