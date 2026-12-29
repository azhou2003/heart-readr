import base64
import io
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import av
from PIL import Image

from worker.main import inspect, play_preview, preview, thumbnails, timeline


def encode(path, rate=30, frames=None, rotation=0):
    """Write tiny, real H.264 recordings with known presentation timestamps."""
    with av.open(str(path), "w") as container:
        stream = container.add_stream("libx264", rate=rate)
        stream.width, stream.height = 320, 180
        stream.pix_fmt = "yuv420p"
        stream.options = {"bf": "0", "crf": "16"}
        if rotation:
            stream.set_display_rotation(rotation)
        for pts, image in frames or [(i, Image.new("RGB", (320, 180), "black")) for i in range(8)]:
            frame = av.VideoFrame.from_image(image)
            frame.pts = pts
            frame.time_base = 1 / Fraction(rate)
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)


class WorkerTests(unittest.TestCase):
    def test_import_uses_source_rate_in_both_containers(self):
        with tempfile.TemporaryDirectory() as directory:
            for extension, rate in [("mp4", 30), ("mov", 24), ("mp4", Fraction(30000, 1001))]:
                with self.subTest(extension=extension, rate=rate):
                    path = Path(directory) / f"numeric.{extension}"
                    encode(path, rate)
                    info = inspect(str(path))
                    self.assertFalse(info["variable"])
                    self.assertAlmostEqual(info["fps"], float(rate))
                    self.assertEqual(info["frames"], 8)
                    self.assertEqual(info["first"]["time"], 0)

    def test_variable_rate_preview_preserves_pts_and_rotation(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "rotated.mov"
            image = Image.new("RGB", (320, 180), "black")
            image.paste("red", (0, 0, 80, 60))
            encode(path, frames=[(pts, image) for pts in [0, 1, 3, 7]], rotation=90)
            info = inspect(str(path))
            self.assertTrue(info["variable"])
            frame = preview(str(path), .2)
            self.assertAlmostEqual(frame["time"], 7 / 30)
            self.assertEqual((frame["width"], frame["height"]), (180, 320))
            rotated = Image.open(io.BytesIO(base64.b64decode(frame["image"])))
            self.assertGreater(rotated.getpixel((10, 300))[0], 220)

            images = thumbnails(str(path), [0, info["lastTime"]])
            for image in images:
                thumbnail = Image.open(io.BytesIO(base64.b64decode(image)))
                self.assertEqual(thumbnail.size, (61, 108))

            frames = []
            with patch("worker.main.sleep"):
                play_preview(str(path), 1 / 30, frames.append)
            self.assertEqual([frame["time"] for frame in frames], [1 / 30, 3 / 30, 7 / 30])
            self.assertTrue(all((frame["width"], frame["height"]) == (180, 320) for frame in frames))

    def test_import_progress_is_measured_from_the_video_scan(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "numeric.mp4"
            encode(path)
            updates = []
            with patch("worker.main.monotonic", side_effect=range(30)):
                info = inspect(str(path), updates.append)
            self.assertEqual(info["frames"], 8)
            self.assertEqual(updates[0], {"stage": "scan", "fraction": None})
            self.assertIn({"stage": "scan", "fraction": 0.5}, updates)
            self.assertEqual(updates[-1], {"stage": "preview", "fraction": None})

    def test_missing_and_duplicate_source_pts_are_errors(self):
        stream = SimpleNamespace(time_base=Fraction(1, 30))
        for stamps in [[0, None], [0, 0]]:
            video = SimpleNamespace(demux=lambda _: [
                SimpleNamespace(size=10, is_discard=False, pts=pts, is_corrupt=False, duration=1)
                for pts in stamps
            ])
            with self.assertRaisesRegex(ValueError, "source frame timestamps"):
                timeline(video, stream)
