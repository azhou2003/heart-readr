import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from worker import ocr
from worker.jobs import Job
from worker.main import Controls, open_video, process, timeline
from worker.test_worker import encode


class ProcessingTests(unittest.TestCase):
    def test_desktop_reader_initializes_medium_only_once(self):
        ocr.desktop_reader.cache_clear()
        self.addCleanup(ocr.desktop_reader.cache_clear)
        with patch.object(ocr, "create_reader") as create:
            self.assertIs(ocr.desktop_reader(), ocr.desktop_reader())
            create.assert_called_once_with("paddle-medium")

    def test_controls_discard_stop_from_a_previous_run(self):
        with patch("worker.main.threading.Thread"):
            controls = Controls()
        controls.run_token = 2
        controls.messages.put(b'{"runToken":1,"stop":true}')
        self.assertFalse(controls.stop_requested())
        controls.messages.put(b'{"runToken":2,"stop":true}')
        self.assertTrue(controls.stop_requested())
        controls.messages.put(None)
        with self.assertRaises(BrokenPipeError):
            controls.stop_requested()

    def test_periodic_checkpoint_uses_elapsed_processing_time(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "sample.mp4"
            encode(source)
            meta = {"kind": "video", "path": str(source), "total": 8, "interval": 1,
                    "size": [320, 180], "model": ocr.DESKTOP_MODEL, "preset": "standard",
                    "checkpointMinutes": 15, "showPreview": False, "regions": [
                        {"id": "1", "name": "Pulse", "box": [0, 0, 60, 50], "referenceTime": None},
                    ]}
            control = SimpleNamespace(stop_requested=lambda: False)
            with open_video(source) as (video, stream):
                stamps, duration, _, _ = timeline(video, stream)
                timeline_data = stamps, duration, stream.time_base
            with Job.create(directory, meta) as job:
                job_id = job.id
                clock = iter([0, 400, 800, 1200])
                accepted = ("82", 1.0, None, True)
                with (patch("worker.main.monotonic", side_effect=lambda: next(clock)),
                      patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                      patch.object(ocr, "read_region", side_effect=[accepted] * 3 + [RuntimeError("interrupted")])):
                    with self.assertRaisesRegex(RuntimeError, "interrupted"):
                        process(job, source, meta, 0, {}, control, timeline_data)
            with Job(directory, job_id) as job:
                self.assertEqual(job.meta()[1:3], (False, 3))
                self.assertEqual(job.db.execute("SELECT count(*) FROM samples").fetchone()[0], 3)

    def test_ambiguous_separators_are_not_silently_normalized(self):
        from PIL import Image

        image = Image.new("RGB", (100, 80))
        for reading in ("1,234", "2 4", "1.2.3", "2٫5"):
            actual, _, reason, _ = ocr.read_region(lambda _: [(reading, 1)], image, (0, 0, 100, 80), .5)
            self.assertEqual((actual, reason), (reading, "Ambiguous separators"))
        self.assertIsNone(ocr.read_region(lambda _: [("-12.5", 1)], image, (0, 0, 100, 80), .5)[2])
