"""Run real desktop OCR, checkpoint/resume, and CSV export on a generated clip."""

import csv
import math
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from .jobs import Job
from .main import inspect, run
from .qa_fixtures import rotated_vfr


def smoke_test(encoder, extension):
    with TemporaryDirectory(prefix="heartreadr-") as directory:
        workspace = Path(directory)
        source = workspace / f"portrait-vfr.{extension}"
        rotated_vfr(source, encoder=encoder)
        renamed = workspace / f"Renamed clip.{extension}"
        copyfile(source, renamed)
        video = inspect(str(source))
        assert video["variable"] and video["frames"] == 7
        root = str(workspace / "jobs")
        settings = {
            "root": root, "path": str(source), "size": [180, 320], "interval": 1,
            "preset": "standard", "checkpointMinutes": 15, "showPreview": False,
            "regions": [{"id": "1", "name": "Pulse", "box": [45, 106, 140, 160], "referenceTime": None}],
        }
        # Stop after the first sample; resume in a separate call using the renamed copy.
        stop = iter([False, False, True])
        checkpoint = run(settings, SimpleNamespace(stop_requested=lambda: next(stop)))
        assert not checkpoint["complete"] and checkpoint["savedSamples"] == 1
        result = run({"id": checkpoint["id"], "path": str(renamed), "root": root},
                     SimpleNamespace(stop_requested=lambda: False))
        assert result["complete"] and [row["sample"] for row in result["rows"]] == list(range(7))
        assert any(row["candidate"] == "123" for row in result["rows"])
        assert any(row["candidate"] == "456" for row in result["rows"])
        output = workspace / "result.csv"
        with Job(root, result["id"]) as job:
            for row in result["rows"]:
                if row["status"] == "pending":
                    assert job.frame(row["sample"])
                    job.review(row["sample"], row["region"], None)
            job.export(output, detailed=False)
        with output.open(encoding="utf-8", newline="") as source_csv:
            header, *rows = csv.reader(source_csv)
        assert header == ["time_stamp_in_sec", "value_per_frame"]
        assert len(rows) == 7 and rows[2][1] == ""
        for row, timestamp in zip(rows, [0, 1, 5, 12, 23, 36, 47]):
            assert math.isclose(float(row[0]), timestamp / 30, abs_tol=1e-9)
        print(f"Real OCR, checkpoint/resume, review, and CSV export passed for {encoder} in {extension}.")


if __name__ == "__main__":
    for encoder, extension in [("libx264", "mov"), ("libx265", "mp4"), ("libx265", "mov")]:
        smoke_test(encoder, extension)
