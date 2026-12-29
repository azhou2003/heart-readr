"""Compare engines on identical frame numbers and manually labeled regions."""

import argparse
import csv
import json
import time
from pathlib import Path

from .main import frame_image, open_video
from .ocr import CUTOFF, create_reader, read_region


def frames(path, interval):
    with open_video(path) as (video, stream):
        for index, frame in enumerate(video.decode(stream)):
            if index % interval == 0:
                yield index, frame_image(frame)


def score(rows, model):
    labeled = [row for row in rows if row[5] is not None]
    return {
        "observations": len(rows), "labeled": len(labeled),
        "exact": sum((row[2] or "") == row[5] for row in labeled) if labeled else None,
        "presets": {preset: {
            "review": sum(row[4] is not None or row[3] is None or row[3] < threshold for row in labeled),
            "wrong_auto": sum(row[4] is None and row[3] is not None and row[3] >= threshold
                              and row[2] != row[5] for row in labeled),
        } for preset, threshold in CUTOFF[model].items()} if labeled else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video")
    parser.add_argument("regions", type=Path, help="JSON object mapping names to upright pixel boxes")
    parser.add_argument("--interval", required=True, type=int)
    parser.add_argument("--model", required=True, choices=CUTOFF)
    parser.add_argument("--labels", type=Path, help="Manual CSV: frame,region,reading; blank means unreadable")
    parser.add_argument("--observations", type=Path, required=True)
    parser.add_argument("--limit", type=int, help="Optional number of sampled frames for speed-only tests")
    parser.add_argument("--score-only", action="store_true", help="Score an existing observations CSV against labels")
    args = parser.parse_args()
    if args.interval < 1:
        parser.error("--interval must be positive")
    regions = json.loads(args.regions.read_text())
    labels = {}
    if args.labels:
        with args.labels.open(newline="") as source:
            labels = {(int(row["frame"]), row["region"]): row["reading"] for row in csv.DictReader(source)}
    if args.score_only:
        if not args.labels:
            parser.error("--score-only requires --labels")
        with args.observations.open(newline="") as source:
            rows = [(int(row["frame"]), row["region"], row["candidate"] or None,
                     float(row["confidence"]) if row["confidence"] else None, row["reason"] or None,
                     labels.get((int(row["frame"]), row["region"]))) for row in csv.DictReader(source)]
        print(json.dumps({"model": args.model, **score(rows, args.model)}, indent=2))
        return

    reader = create_reader(args.model)
    start = time.monotonic()
    rows = []
    with args.observations.open("w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["frame", "region", "candidate", "confidence", "reason", "reference"])
        for index, image in frames(args.video, args.interval):
            for name, box in regions.items():
                candidate, confidence, reason, _ = read_region(reader, image, box, 0)
                row = (index, name, candidate, confidence, reason, labels.get((index, name)))
                writer.writerow(row)
                rows.append(row)
            if args.limit and index // args.interval + 1 >= args.limit:
                break
    print(json.dumps({
        "model": args.model, "seconds": round(time.monotonic() - start, 2), **score(rows, args.model),
    }, indent=2))


if __name__ == "__main__":
    main()
