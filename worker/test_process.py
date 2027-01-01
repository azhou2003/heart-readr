import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image

from worker import ocr
from worker.jobs import Job
from worker.main import Controls, open_video, process, run, timeline
from worker.test_worker import encode
from worker.test_tracking import display_frame
from worker.tracking import RegionTracker


class ProcessingTests(unittest.TestCase):
    def test_long_tracking_loss_keeps_reading_last_box_without_pausing(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "tracked.mp4"
            encode(source, rate=1)
            box = [10, 0, 70, 50]
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "interval": 1,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [{"id": "1", "name": "Pulse", "box": box, "referenceTime": 0}],
            }
            strong = ("82", 1.0, None, "82")
            blank = (None, None, "No reading", None)
            with (patch("worker.main.emit") as emit, patch.object(ocr, "desktop_reader"),
                  patch("worker.main.tracking_reference") as reference,
                  patch.object(ocr, "read_region", side_effect=[strong] + [blank] * 6 + [strong]) as read):
                tracker = reference.return_value
                tracker.box = box
                tracker.snapshot.return_value = {"box": box, "misses": 7}
                tracker.locate.side_effect = [box] + [None] * 7
                tracker.confirm_last_box.return_value = False
                result = run(request, SimpleNamespace(stop_requested=lambda: False))
            self.assertEqual([call.args[2] for call in read.call_args_list], [box] * 8)
            self.assertFalse(any("pause" in call.kwargs["progress"] for call in emit.call_args_list))
            self.assertEqual(result["pending"], 7)
            last = result["rows"][-1]
            self.assertEqual(last["reason"], "Tracking uncertain")
            self.assertEqual(last["candidate"], "82")
            self.assertIsNone(last["value"])

    def test_clear_readings_recover_last_box_after_loss(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "tracked.mp4"
            encode(source, rate=1)
            image, box = display_frame(60, 50, "82")
            tracker = RegionTracker(image, box, Fraction(0))
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "interval": 1,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [{"id": "1", "name": "Pulse", "box": list(box), "referenceTime": 0}],
            }
            strong = ("82", .95, None, "82")
            weak = ("82", .94, "Low confidence", "82")
            blank = (None, None, "No reading", None)
            with (patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                  patch("worker.main.tracking_reference", return_value=tracker),
                  patch.object(ocr, "read_region", side_effect=[
                      strong, blank, strong, weak, strong, strong, ("83", .99, None, "83"), blank])):
                result = run(request, SimpleNamespace(stop_requested=lambda: False))
            rows = result["rows"]
            self.assertEqual([row["trackingUncertain"] for row in rows],
                             [False, True, True, True, True, False, False, True])
            self.assertEqual([row["value"] for row in rows[5:7]], ["82", "83"])
            self.assertEqual(result["pending"], 5)

    def test_standard_confidence_boundary(self):
        image = Image.new("L", (64, 64))
        for preset, score, expected in [
            ("standard", .95, None),
            ("standard", .94999, "Low confidence"),
            ("strict", .99, None),
            ("strict", .98999, "Low confidence"),
            ("lenient", .90, None),
            ("lenient", .89999, "Low confidence"),
        ]:
            with self.subTest(preset=preset, score=score):
                cutoff = ocr.CUTOFF[ocr.DESKTOP_MODEL][preset]
                for raw in ("82", "82 PR", "82PR", "HR: 82 bpm"):
                    result = ocr.read_region(lambda _: [(raw, score)], image, (0, 0, 64, 64), cutoff)
                    self.assertEqual(result, ("82", score, expected, raw))

    def test_display_labels_and_split_detections(self):
        image = Image.new("L", (64, 64))

        def read(parts):
            return ocr.read_region(lambda _: parts, image, (0, 0, 64, 64), .95)

        self.assertEqual(read([("92", .99), ("PR", .96)]), ("92", .96, None, "92 PR"))
        self.assertEqual(read([("92", .94), ("PR", 1)])[2], "Low confidence")
        self.assertEqual(read([("PR", 1), ("92", float("nan"))])[2], "Low confidence")
        self.assertEqual(read([("−1.20°C", .99)]), ("-1.20", .99, None, "−1.20°C"))
        self.assertEqual(read([("92", 1), ("98", 1)])[2], "Multiple readings")
        for raw in ("9O", "O.5", "HR 92 PR 98", "120/80", "92,5", "1,234", "PR", "9 2 PR", "92?"):
            with self.subTest(raw=raw):
                self.assertIsNotNone(read([(raw, 1)])[2])

    def test_agreement_requires_exact_independent_matches_and_standard_preset(self):
        def candidate(value="82", score=1.0, reason=None):
            return {"candidate": value, "confidence": score, "reason": reason,
                    "status": "pending" if reason else "accepted", "value": None if reason else value}

        strong = candidate()
        weak = candidate(score=.92, reason="Low confidence")
        for before, middle, after, preset in [
            (strong, weak, strong, "strict"),
            (strong, weak, candidate("82.0"), "standard"),
            (strong, dict(weak, ocrText="82 PR"), strong, "standard"),
            (strong, weak, weak, "standard"),
            (weak, weak, strong, "standard"),
            (candidate(score=.92), weak, strong, "standard"),
            (strong, candidate(score=.89999, reason="Low confidence"), strong, "standard"),
            (strong, candidate(score=None, reason="Low confidence"), strong, "standard"),
            (strong, candidate(reason="Tracking uncertain"), strong, "standard"),
            (strong, candidate(reason="Multiple readings"), strong, "standard"),
            (strong, candidate(reason="Malformed reading"), strong, "standard"),
            (strong, candidate(reason="Sudden change"), strong, "standard"),
        ]:
            with self.subTest(before=before, middle=middle, after=after, preset=preset):
                cutoff = ocr.CUTOFF[ocr.DESKTOP_MODEL][preset]
                previous = {"a": middle.copy()}
                self.assertFalse(ocr.validate_neighbors({"a": before}, previous, {"a": after.copy()}, preset, cutoff))
                self.assertEqual(previous["a"], middle)

    def test_standard_jump_reference_requires_accepted_or_high_confidence(self):
        for score, reason, expected in [(.92, "Low confidence", None), (.95, None, "Sudden change")]:
            previous = {"a": {"candidate": "12", "confidence": score, "reason": reason,
                              "status": "pending" if reason else "accepted"}}
            current = {"a": {"candidate": "120", "reason": None}}
            ocr.validate_neighbors({}, previous, current, "standard", .95)
            self.assertEqual(current["a"]["reason"], expected)

    def test_jump_boundaries_and_pending_reference(self):
        for a, b, reason, expected in [
            ("120", "20", "Low confidence", True),
            ("20", "120", None, True),
            ("-2.0", "-1.0", None, True),
            ("-2.0", "-1.01", None, False),
            ("0", "0.0", None, False),
            ("1", "-1", None, True),
            ("80", "18", "Tracking uncertain", False),
        ]:
            with self.subTest(a=a, b=b, reason=reason):
                previous = {"a": {"candidate": a, "confidence": .99995, "reason": reason,
                                  "status": "pending" if reason else "accepted"}}
                row = {"candidate": b, "reason": None, "value": b, "status": "accepted"}
                ocr.validate_neighbors({}, previous, {"a": row}, "strict", ocr.CUTOFF[ocr.DESKTOP_MODEL]["strict"])
                self.assertEqual(row["reason"], "Sudden change" if expected else None)
                self.assertEqual(row["value"], None if expected else b)

    def test_neighbor_validation_across_resume_and_shared_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "neighbors.mp4"
            encode(source)
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "interval": 1,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [
                    {"id": "1", "name": "Pulse", "box": [0, 0, 60, 50], "referenceTime": None},
                    {"id": "2", "name": "Other", "box": [80, 0, 140, 50], "referenceTime": None},
                ],
            }
            strong = ("118", 1.0, None, "118 PR")
            weak = ("118", .90, "Low confidence", "118 PR")
            jump = ("18", 1.0, None, "18 PR")
            blank = (None, None, "No reading", None)
            pulse = [strong, weak, strong, weak, strong, jump, strong, weak]
            other = [strong, blank, strong, strong, strong, strong, strong, strong]
            readings = [item for pair in zip(pulse, other) for item in pair]
            stop = iter([False, False, False, True])
            with (patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                  patch.object(ocr, "read_region", side_effect=readings)):
                saved = run(request, SimpleNamespace(stop_requested=lambda: next(stop)))
                self.assertEqual(saved["savedSamples"], 2)
                result = run({**request, "id": saved["id"]}, SimpleNamespace(stop_requested=lambda: False))
            rows = result["rows"][::2]
            self.assertEqual(result["pending"], 3)
            self.assertEqual([r["value"] for r in rows], ["118"] * 5 + [None, "118", None])
            self.assertEqual(rows[1]["confidence"], .90)
            self.assertTrue(rows[1]["hasFrame"])  # Other still needs review.
            self.assertFalse(rows[3]["hasFrame"])
            self.assertEqual(rows[5]["reason"], "Sudden change")
            self.assertEqual(rows[5]["candidate"], "18")
            self.assertEqual(rows[5]["ocrText"], "18 PR")
            self.assertEqual(rows[1]["ocrText"], "118 PR")
            self.assertTrue(rows[5]["hasFrame"])
            self.assertEqual(rows[7]["reason"], "Low confidence")
            self.assertEqual(result["rows"][11]["status"], "accepted")

    def test_sparse_samples_do_not_corroborate_or_flag_jumps(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "sparse.mp4"
            encode(source, rate=1)
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "interval": 2,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [{"id": "1", "name": "Pulse", "box": [0, 0, 60, 50], "referenceTime": None}],
            }
            strong = ("118", 1.0, None, "118")
            readings = [strong, ("118", .92, "Low confidence", "118"), strong, ("18", 1.0, None, "18")]
            with (patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                  patch.object(ocr, "read_region", side_effect=readings)):
                result = run(request, SimpleNamespace(stop_requested=lambda: False))
            self.assertEqual([r["reason"] for r in result["rows"]], [None, "Low confidence", None, None])

    def test_rounded_total_caps_new_runs_and_preserves_older_checkpoints(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "sample.mp4"
            encode(source, rate=1)
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "interval": 6,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [{"id": "1", "name": "Pulse", "box": [0, 0, 60, 50], "referenceTime": None}],
            }
            control = SimpleNamespace(stop_requested=lambda: False)
            with (patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                  patch.object(ocr, "read_region", return_value=("118", 1.0, None, "118"))):
                result = run(request, control)
                self.assertEqual(result["total"], 1)  # Eight frames / six rounds down.
                self.assertEqual([row["time"] for row in result["rows"]], [0])

                # Simulate a checkpoint saved after one sample by a version that rounded up.
                stop = iter([False, False, True])
                saved = run(request, SimpleNamespace(stop_requested=lambda: next(stop)))
                self.assertEqual(saved["savedSamples"], 1)
                with Job(directory, saved["id"]) as job, job.db:
                    job.db.execute("UPDATE job SET metadata = json_set(metadata, '$.total', 2)")
                resumed = run({**request, "id": saved["id"]}, control)
                self.assertEqual(resumed["total"], 2)
                self.assertEqual([row["time"] for row in resumed["rows"]], [0, 6])

    def test_whole_number_rate_uses_nearest_frames_across_resume(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "fractional-fps.mp4"
            fps = Fraction(299997, 10000)
            encode(source, rate=fps)
            request = {
                "root": directory, "path": str(source), "size": [320, 180], "rate": 10,
                "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
                "regions": [{"id": "1", "name": "Pulse", "box": [0, 0, 60, 50], "referenceTime": None}],
            }
            stop = iter([False, False, True])
            control = SimpleNamespace(stop_requested=lambda: False)
            with (patch("worker.main.emit"), patch.object(ocr, "desktop_reader"),
                  patch.object(ocr, "read_region", return_value=("118", 1.0, None, "118"))):
                saved = run(request, SimpleNamespace(stop_requested=lambda: next(stop)))
                self.assertEqual((saved["savedSamples"], saved["total"]), (1, 3))
                resumed = run({**request, "id": saved["id"]}, control)
                self.assertEqual([round(row["time"] * float(fps)) for row in resumed["rows"]], [0, 3, 6])

                result = run({**request, "rate": 12}, control)
                self.assertEqual([round(row["time"] * float(fps)) for row in result["rows"]], [0, 2, 5])
                result = run({**request, "rate": 30}, control)
                self.assertEqual(result["savedSamples"], 8)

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
                accepted = ("82", 1.0, None, "82")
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
