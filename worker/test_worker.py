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


def encode(path, rate=30, frames=None, rotation=0, encoder="libx264"):
    """Write a tiny, real recording with known presentation timestamps."""
    with av.open(str(path), "w") as container:
        stream = container.add_stream(encoder, rate=rate)
        stream.width, stream.height = 320, 180
        stream.pix_fmt = "yuv420p"
        if encoder == "libx264":
            stream.options = {"bf": "0", "crf": "16"}
        elif encoder == "libx265":
            stream.options = {
                "crf": "16",
                "x265-params": "b-adapt=0:pools=1:frame-threads=1:log-level=error",
            }
            if path.suffix == ".mov":
                stream.codec_context.codec_tag = "hvc1"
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
        cases = [
            ("libx264", "mp4", 30), ("libx264", "mov", 24), ("libx264", "mp4", Fraction(30000, 1001)),
            ("libx265", "mp4", 30), ("libx265", "mov", Fraction(30000, 1001)),
        ]
        with tempfile.TemporaryDirectory() as directory:
            for encoder, extension, rate in cases:
                with self.subTest(encoder=encoder, extension=extension, rate=rate):
                    path = Path(directory) / f"numeric.{extension}"
                    encode(path, rate, encoder=encoder)
                    info = inspect(str(path))
                    self.assertFalse(info["variable"])
                    self.assertAlmostEqual(info["fps"], float(rate))
                    self.assertEqual(info["frames"], 8)
                    self.assertEqual(info["first"]["time"], 0)

    def test_variable_rate_preview_preserves_pts_and_rotation(self):
        with tempfile.TemporaryDirectory() as directory:
            image = Image.new("RGB", (320, 180), "black")
            image.paste("red", (0, 0, 80, 60))
            for encoder, extension in [("libx264", "mov"), ("libx265", "mp4"), ("libx265", "mov")]:
                with self.subTest(encoder=encoder, extension=extension):
                    path = Path(directory) / f"rotated-{encoder}.{extension}"
                    encode(path, frames=[(pts, image) for pts in [0, 1, 3, 7]], rotation=90,
                           encoder=encoder)
                    info = inspect(str(path))
                    self.assertTrue(info["variable"])
                    self.assertEqual(info["frames"], 4)
                    self.assertAlmostEqual(info["lastTime"], 7 / 30)
                    self.assertEqual((info["first"]["width"], info["first"]["height"]), (180, 320))
                    frame = preview(str(path), .2)
                    self.assertAlmostEqual(frame["time"], 7 / 30)
                    self.assertEqual((frame["width"], frame["height"]), (180, 320))
                    rotated = Image.open(io.BytesIO(base64.b64decode(frame["image"])))
                    self.assertGreater(rotated.getpixel((10, 300))[0], 220)

                    images = thumbnails(str(path), [0, info["lastTime"]])
                    self.assertEqual(len(images), 2)
                    for encoded_image in images:
                        thumbnail = Image.open(io.BytesIO(base64.b64decode(encoded_image)))
                        self.assertEqual(thumbnail.size, (61, 108))

                    frames = []
                    with patch("worker.main.sleep"), patch("worker.main.monotonic", return_value=0):
                        play_preview(str(path), 1 / 30, frames.append)
                    self.assertEqual([frame["time"] for frame in frames], [1 / 30, 3 / 30, 7 / 30])
                    self.assertTrue(all((frame["width"], frame["height"]) == (180, 320) for frame in frames))

    def test_rejects_unsupported_codec_and_container(self):
        with tempfile.TemporaryDirectory() as directory:
            for extension in ("mp4", "mov"):
                with self.subTest(extension=extension):
                    path = Path(directory) / f"unsupported.{extension}"
                    encode(path, encoder="mpeg4")
                    with self.assertRaisesRegex(ValueError, r"uses mpeg4.*H\.264 or HEVC"):
                        inspect(str(path))
            path = Path(directory) / "unsupported.mkv"
            encode(path, encoder="libx265")
            with self.assertRaisesRegex(ValueError, "Choose an MP4 or MOV video"):
                inspect(str(path))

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
