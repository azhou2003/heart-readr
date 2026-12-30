"""Local job storage. Samples and their evidence commit with the checkpoint."""

import base64
import csv
import hashlib
import json
import os
import re
import sqlite3
import tempfile
import uuid
from contextlib import closing, contextmanager
from decimal import Decimal, InvalidOperation
from pathlib import Path
from time import time

NUMBER = re.compile(r"-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)")
# Allow labels and units around one number, but never join separate readings
# or extract a fragment from an ambiguous decimal or thousands separator.
LABELED_NUMBER = re.compile(r"[^0-9.,’'，٫٬+−-]*([+−-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))[^0-9.,’'，٫٬+−-]*")
STAMP = "time_stamp_in_sec"
BASIC_SINGLE = [STAMP, "value_per_frame"]
DETAILED = [STAMP, "region", "reading", "ocr_confidence", "review_status"]
CSV_STATUSES = {"accepted", "confirmed", "corrected", "unreadable", "pending"}


def export_value(row):
    if row["status"] != "pending":
        return row["value"]
    match = LABELED_NUMBER.fullmatch(row["candidate"] or "")
    if not match:
        return None
    return match[1].removeprefix("+").replace("−", "-")


def validate_names(names):
    if not names or any(not isinstance(name, str) or not name.strip() or name.strip() == STAMP for name in names):
        raise ValueError(f"Use a nonempty region name other than {STAMP}.")
    if len({name.strip().casefold() for name in names}) != len(names):
        raise ValueError("Region names must be distinct.")


def fingerprint(path):
    with open(path, "rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


@contextmanager
def run_lock(root):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(root / ".run-lock", timeout=0)) as db:
        try:
            db.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError as error:
            if error.sqlite_errorcode == sqlite3.SQLITE_BUSY:
                raise ValueError("Another HeartReadr run is active.") from error
            raise
        yield


class Job:
    def __init__(self, root, job_id):
        if not isinstance(job_id, str) or not re.fullmatch(r"[0-9a-f]{32}", job_id):
            raise ValueError("Invalid job ID.")
        self.id = job_id
        self.file = Path(root) / f"{job_id}.sqlite3"
        self.db = sqlite3.connect(f"{self.file.resolve().as_uri()}?mode=rw", uri=True)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.db.close()

    @classmethod
    def create(cls, root, metadata, samples=(), complete=False):
        root = Path(root)
        root.mkdir(parents=True, exist_ok=True)
        job_id = uuid.uuid4().hex
        temporary = root / f".{job_id}.new"
        try:
            with closing(sqlite3.connect(temporary)) as db, db:
                db.executescript("""
                    CREATE TABLE job (metadata TEXT NOT NULL, complete INTEGER NOT NULL,
                                      next_sample INTEGER NOT NULL, runtime TEXT NOT NULL);
                    CREATE TABLE samples (sample INTEGER PRIMARY KEY, stamp TEXT NOT NULL,
                                          readings TEXT NOT NULL, frame BLOB);
                """)
                db.execute("INSERT INTO job VALUES (?, ?, ?, '{}')",
                           (json.dumps({**metadata, "created": time()}), complete, len(samples)))
                db.executemany("INSERT INTO samples VALUES (?, ?, ?, NULL)",
                               ((i, stamp, json.dumps(readings)) for i, (stamp, readings) in enumerate(samples)))
            os.replace(temporary, root / f"{job_id}.sqlite3")
        finally:
            temporary.unlink(missing_ok=True)
        return cls(root, job_id)

    def meta(self):
        metadata, complete, next_sample, runtime = self.db.execute("SELECT * FROM job").fetchone()
        return json.loads(metadata), bool(complete), next_sample, json.loads(runtime)

    def append(self, sample, stamp, readings, frame):
        self.db.execute("INSERT INTO samples VALUES (?, ?, ?, ?)",
                        (sample, stamp, json.dumps(readings), frame))

    def recent_samples(self, next_sample):
        return [(float(stamp), {row["region"]: row for row in json.loads(readings)})
                for stamp, readings in self.db.execute(
                    "SELECT stamp, readings FROM samples WHERE sample >= ? AND sample < ? ORDER BY sample",
                    (next_sample - 2, next_sample))]

    def update_agreement(self, sample, readings):
        # Keep the shared review frame if another region still needs it.
        pending = any(row["status"] == "pending" for row in readings)
        self.db.execute("""UPDATE samples SET readings=?, frame=CASE WHEN ? THEN frame ELSE NULL END
                           WHERE sample=?""", (json.dumps(readings), pending, sample))

    def checkpoint(self, next_sample, runtime, complete=False):
        self.db.execute("UPDATE job SET complete=?, next_sample=?, runtime=?",
                        (complete, next_sample, json.dumps(runtime)))
        self.db.commit()

    def summary(self):
        meta, complete, next_sample, _ = self.meta()
        path = Path(meta["path"])
        pending = self.db.execute("""
            SELECT count(*) FROM samples, json_each(samples.readings)
            WHERE json_extract(json_each.value, '$.status') = 'pending'
        """).fetchone()[0] if complete else 0
        return {
            "id": self.id, "name": path.name, "created": meta["created"],
            "complete": complete, "savedSamples": next_sample, "total": meta["total"],
            "kind": meta["kind"], "diskBytes": self.file.stat().st_size,
            "originalPath": str(path) if path.parent.is_dir() else None,
            "model": meta.get("model"),
            "pending": pending,
        }

    def load(self):
        meta, complete, _, _ = self.meta()
        result = {**self.summary(), "regions": meta["regions"], "size": meta.get("size")}
        result["rows"] = [
            {**entry, "sample": sample, "time": float(stamp), "hasFrame": has_frame}
            for sample, stamp, readings, has_frame in self.db.execute(
                "SELECT sample, stamp, readings, frame IS NOT NULL FROM samples ORDER BY sample"
            )
            for entry in json.loads(readings)
        ] if complete else []
        return result

    def frame(self, sample):
        item = self.db.execute("SELECT frame FROM samples WHERE sample=?", (sample,)).fetchone()
        if not item or item[0] is None:
            raise ValueError("No saved source frame is available for this sample.")
        return base64.b64encode(item[0]).decode("ascii")

    def review(self, sample, region, value):
        if value is not None and (not isinstance(value, str) or not NUMBER.fullmatch(value)):
            raise ValueError("Enter a number using a period and an optional minus sign.")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if not self.meta()[1]:
                raise ValueError("Complete processing before editing readings.")
            item = self.db.execute("SELECT readings FROM samples WHERE sample=?", (sample,)).fetchone()
            readings = json.loads(item[0]) if item else []
            row = next((row for row in readings if row["region"] == region), None)
            if row is None:
                raise ValueError("Reading not found.")
            row.update(value=value, status=(
                "unreadable" if value is None else "confirmed" if value == row["candidate"] else "corrected"
            ))
            self.db.execute("UPDATE samples SET readings=? WHERE sample=?", (json.dumps(readings), sample))
        return {"value": row["value"], "status": row["status"]}

    def export(self, destination, detailed):
        meta, complete, _, _ = self.meta()
        if not complete:
            raise ValueError("Complete processing before exporting.")
        names = {region["id"]: region["name"] for region in meta["regions"]}
        destination = Path(destination)
        if destination.suffix.lower() != ".csv":
            raise ValueError("Choose a filename ending in .csv.")
        if destination.resolve() == Path(meta["path"]).resolve():
            raise ValueError("Choose a different filename so the original source is preserved.")
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="",
                                             dir=destination.parent, delete=False) as output:
                temporary = Path(output.name)
                writer = csv.writer(output, lineterminator="\n")
                writer.writerow(DETAILED if detailed else BASIC_SINGLE if len(names) == 1 else [STAMP, *names.values()])
                for stamp, data in self.db.execute("SELECT stamp, readings FROM samples ORDER BY sample"):
                    readings = json.loads(data)
                    if detailed:
                        writer.writerows((stamp, names[row["region"]], export_value(row),
                                          row["confidence"], row["status"]) for row in readings)
                    else:
                        values = {row["region"]: export_value(row) for row in readings}
                        writer.writerow([stamp, *(values[region] for region in names)])
            os.replace(temporary, destination)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        return {"name": destination.name}


def history(root):
    jobs = []
    for entry in Path(root).glob("*.sqlite3"):
        with Job(root, entry.stem) as job:
            jobs.append(job.summary())
    return sorted(jobs, key=lambda job: job["created"], reverse=True)


def import_csv(root, path):
    with open(path, encoding="utf-8-sig", newline="") as source:
        table = csv.reader(source)
        header, data = next(table, []), list(table)
    if not data or not header or header[0] != STAMP:
        raise ValueError(f"Choose a HeartReadr CSV with a {STAMP} column and at least one reading.")
    detailed = header == DETAILED
    single_region = header == BASIC_SINGLE
    if any(len(row) != len(header) for row in data):
        raise ValueError("CSV rows must have the same number of fields as the header.")
    names = list(dict.fromkeys(row[1] for row in data)) if detailed else header[1:]
    validate_names(names)
    ids = {name: str(index) for index, name in enumerate(names)}
    by_stamp = {}
    for row in data:
        if len(row[0]) > 64 or not NUMBER.fullmatch(row[0]):
            raise ValueError("CSV timestamps must be numbers written with a period.")
        try:
            stamp = Decimal(row[0])
        except InvalidOperation as error:
            raise ValueError("CSV timestamps must be numbers.") from error
        if not stamp.is_finite() or abs(stamp) > 1e12:
            raise ValueError("CSV contains an invalid timestamp.")
        readings = by_stamp.setdefault(stamp, {})
        fields = [(row[1], row[2])] if detailed else zip(names, row[1:])
        for name, value in fields:
            if single_region and value == "nan":
                value = ""
            invalid = bool(value) and not NUMBER.fullmatch(value)
            needs_review = single_region and invalid and re.fullmatch(r"[0-9.,]+", value)
            if name in readings or invalid and not needs_review:
                raise ValueError("CSV contains a duplicate or invalid reading.")
            confidence = None
            status = "pending" if needs_review else "accepted" if value else "unreadable"
            if detailed:
                confidence = float(row[3]) if row[3] else None
                if confidence is not None and not 0 <= confidence <= 1:
                    raise ValueError("CSV contains an invalid OCR confidence.")
                status = row[4]
                invalid_final = invalid or (status == "unreadable") != (not value)
                if status not in CSV_STATUSES or (status != "pending" and invalid_final):
                    raise ValueError("CSV contains an invalid review status.")
            needs_review = status == "pending"
            reason = "Pending review in CSV" if detailed else "Ambiguous reading in CSV"
            readings[name] = {
                "region": ids[name], "candidate": value or None, "confidence": confidence,
                "reason": reason if needs_review else None,
                "value": None if needs_review else value or None, "status": status, "box": None,
                "trackingUncertain": False,
            }
    if any(len(readings) != len(names) for readings in by_stamp.values()):
        raise ValueError("Each timestamp must contain one reading for each region.")
    samples = [(format(stamp, "f"), [readings[name] for name in names])
               for stamp, readings in sorted(by_stamp.items())]
    regions = [{"id": ids[name], "name": name} for name in names]
    with Job.create(root, {"kind": "csv", "path": str(Path(path).resolve()), "total": len(samples),
                           "regions": regions}, samples, complete=True) as job:
        return job.load()
