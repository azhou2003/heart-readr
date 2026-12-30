import csv
import tempfile
import unittest
from pathlib import Path

from worker.jobs import Job, fingerprint, history, import_csv, validate_names


def row(region, value, status="accepted"):
    return {"region": region, "value": value, "candidate": value, "status": status, "confidence": None,
            "reason": "No reading" if status == "pending" else None, "box": None, "trackingUncertain": False}


class JobTests(unittest.TestCase):
    def test_partial_review_uses_candidates_only_for_pending_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            candidates = ["81", "82", None, "-3.5", "=1+1", "HR: 082 bpm", "−1.20°C", "N/A",
                          "120/80", "1.2.3", "98%", "3 4", "Pulse +75", "O.5"]
            expected = ["80", "", "", "-3.5", "", "082", "-1.20", "", "", "", "98", "", "75", ".5"]
            meta = {"kind": "video", "path": "/recording.mov", "total": len(candidates),
                    "regions": [{"id": "a", "name": "Pulse"}]}
            detailed = Path(directory) / "results.csv"
            basic = Path(directory) / "basic.csv"
            with Job.create(directory, meta) as job:
                for i, text in enumerate(candidates):
                    pending = dict(row("a", None, "pending"), candidate=text)
                    job.append(i, str(i), [pending], b"frame")
                job.checkpoint(len(candidates), {}, complete=True)
                job.review(0, "a", "80")
                job.review(1, "a", None)
                job.export(detailed, detailed=True)
                job.export(basic, detailed=False)
                self.assertEqual(job.load()["rows"][5]["candidate"], "HR: 082 bpm")
            with basic.open(encoding="utf-8", newline="") as source:
                self.assertEqual([r["value_per_frame"] for r in csv.DictReader(source)], expected)
            with detailed.open(encoding="utf-8", newline="") as source:
                rows = list(csv.DictReader(source))
            self.assertEqual([r["reading"] for r in rows], expected)
            imported = import_csv(directory, str(detailed))
            self.assertEqual(imported["pending"], len(candidates) - 2)

    def test_checkpoints_are_atomic_and_do_not_publish_partial_work(self):
        with tempfile.TemporaryDirectory() as directory:
            meta = {"kind": "video", "path": "/recording.mov", "total": 3,
                    "regions": [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}]}
            with Job.create(directory, meta) as job:
                job_id = job.id
                job.append(0, "0", [row("a", "8"), row("b", None, "pending")], b"evidence")
                job.checkpoint(1, {"tracking": {"b": {"box": [0, 0, 2, 2]}}})
                with self.assertRaisesRegex(ValueError, "Complete processing"):
                    job.export(Path(directory) / "partial.csv", detailed=False)
                job.append(1, "0.4", [row("a", "8"), row("b", "3")], None)
            self.assertEqual(history(directory)[0]["savedSamples"], 1)
            with Job(directory, job_id) as job:
                self.assertEqual(job.meta()[3]["tracking"]["b"]["box"], [0, 0, 2, 2])
                job.append(1, "0.4", [row("a", "8"), row("b", "3")], None)
                job.checkpoint(2, {}, complete=True)
            with Job(directory, job_id) as job:
                self.assertEqual([item["sample"] for item in job.load()["rows"]], [0, 0, 1, 1])
                self.assertEqual(job.frame(0), "ZXZpZGVuY2U=")

    def test_review_is_durable_and_basic_and_detailed_csv_keep_unreadable_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            meta = {"kind": "video", "path": "/recording.mov", "total": 1,
                    "regions": [{"id": "a", "name": "Pulse"}, {"id": "b", "name": "Temperature, °C"}]}
            basic, detailed = Path(directory) / "basic.csv", Path(directory) / "detailed.csv"
            with Job.create(directory, meta) as job:
                job_id = job.id
                pending = dict(row("b", None, "pending"), candidate="37", confidence=.98, reason="Low confidence")
                job.append(0, "0.1001", [row("a", "81"), pending], b"frame")
                job.checkpoint(1, {}, complete=True)
                job.export(basic, detailed=False)
                job.export(detailed, detailed=True)
            self.assertEqual(basic.read_text(encoding="utf-8").splitlines()[-1], "0.1001,81,37")
            self.assertEqual(history(directory)[0]["pending"], 1)
            imported = import_csv(directory, str(detailed))["rows"][1]
            self.assertEqual(imported["candidate"], "37")
            self.assertEqual((imported["status"], imported["value"], imported["confidence"]), ("pending", None, .98))
            with Job(directory, job_id) as job:
                self.assertEqual(job.load()["rows"][1]["candidate"], "37")
                job.review(0, "b", None)
                job.review(0, "a", "-12.5")
            with Job(directory, job_id) as job:
                self.assertEqual([entry["status"] for entry in job.load()["rows"]], ["corrected", "unreadable"])
                job.export(basic, detailed=False)
                job.export(detailed, detailed=True)
            self.assertEqual(basic.read_text(encoding="utf-8"), 'time_stamp_in_sec,Pulse,"Temperature, °C"\n0.1001,-12.5,\n')
            with detailed.open(encoding="utf-8", newline="") as source:
                self.assertEqual(list(csv.reader(source))[-1], ["0.1001", "Temperature, °C", "", "0.98", "unreadable"])
            imported = import_csv(directory, str(detailed))
            self.assertEqual([entry["value"] for entry in imported["rows"]], ["-12.5", None])

    def test_single_region_legacy_csv_and_source_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            original, copied, exported = (Path(directory) / name for name in ("a.csv", "b.csv", "out.csv"))
            original.write_bytes(b'time_stamp_in_sec,value_per_frame\n0,42\n0.2,nan\n0.4,"1,234"\n')
            copied.write_bytes(original.read_bytes())
            self.assertEqual(fingerprint(original), fingerprint(copied))
            copied.write_bytes(copied.read_bytes() + b"\n")
            self.assertNotEqual(fingerprint(original), fingerprint(copied))
            imported = import_csv(directory, str(original))
            self.assertEqual([entry["status"] for entry in imported["rows"]], ["accepted", "unreadable", "pending"])
            with Job(directory, imported["id"]) as job:
                job.export(exported, detailed=False)
                self.assertTrue(exported.read_bytes().endswith(b"0.4,\n"))
                job.review(2, "0", "1234")
                job.export(exported, detailed=False)
            self.assertEqual(exported.read_bytes(), b"time_stamp_in_sec,value_per_frame\n0,42\n0.2,\n0.4,1234\n")
            for names in (["", "Pulse"], ["Pulse", " pulse "], ["time_stamp_in_sec"]):
                with self.assertRaises(ValueError):
                    validate_names(names)
