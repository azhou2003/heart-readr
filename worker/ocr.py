import math
import os
import re
from decimal import Decimal
from functools import cache

import numpy as np
from PIL import Image

DESKTOP_MODEL = "paddle-medium"

# CPU confidence scales differ substantially between engines.
CUTOFF = {
    "easyocr": {"lenient": .55, "standard": .75, "strict": .93},
    "paddle-small": {"lenient": .93, "standard": .9999, "strict": .99995},
    "paddle-medium": {"lenient": .90, "standard": .95, "strict": .99},
}


def create_reader(model):
    threads = min(4, os.cpu_count() or 1)
    if model == "easyocr":
        import easyocr
        import torch

        torch.set_num_threads(threads)
        reader = easyocr.Reader(["en"], gpu=False, verbose=False)
        return lambda image: [(text, score) for _, text, score in reader.readtext(image)]

    from paddleocr import PaddleOCR

    tier = {"paddle-small": "small", "paddle-medium": "medium"}[model]
    reader = PaddleOCR(
        text_detection_model_name=f"PP-OCRv6_{tier}_det",
        text_recognition_model_name=f"PP-OCRv6_{tier}_rec",
        use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False,
        # The Windows Paddle wheel's oneDNN executor cannot run PP-OCRv6's PIR array attributes.
        enable_mkldnn=os.name != "nt",
        device="cpu", cpu_threads=threads, text_rec_score_thresh=0,
    )

    def predict(image):
        result = reader.predict(np.repeat(image[..., None], 3, axis=2))[0]
        return list(zip(result["rec_texts"], result["rec_scores"]))

    return predict


@cache
def desktop_reader():
    """Keep the Paddle predictors alive for the lifetime of the desktop worker."""
    return create_reader(DESKTOP_MODEL)


# Auto-accept only known labels. Stripping arbitrary text (as for provisional
# CSV export) could silently turn a misread digit such as "9O" into "9".
_LABEL = r"(?:PR|HR|BPM|PULSE|HEART\s+RATE|RR|RPM|TEMP|SYS|DIA|MAP)"
_DISPLAY = re.compile(
    rf"(?:(?:{_LABEL})\s*:?\s*)?"
    r"([+−-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))"
    rf"(?:\s*(?:{_LABEL}|%|°[CF]|mmHg|/min))?",
    re.IGNORECASE | re.ASCII,
)


def read_region(reader, image, box, cutoff):
    """Return numeric candidate, confidence, review reason and original OCR text."""
    crop = image.crop(box).convert("L")
    if crop.height < 64:
        scale = min(64 / crop.height, max(1, 1600 / crop.width))
        crop = crop.resize((round(crop.width * scale), round(crop.height * scale)), Image.Resampling.BICUBIC)
    detections = reader(np.asarray(crop))
    if not detections:
        return None, None, "No reading", None
    parts = [text.strip() for text, _ in detections]
    raw = candidate = " ".join(parts)
    scores = [float(score) for _, score in detections]
    confidence = min(scores) if all(map(math.isfinite, scores)) else None
    match = _DISPLAY.fullmatch(raw)
    if match and all(parts):
        candidate = match[1].removeprefix("+").replace("−", "-")
        reason = "Low confidence" if confidence is None or confidence < cutoff else None
    elif len(detections) > 1:
        reason = "Multiple readings"
    elif any(mark in candidate for mark in ",’'，٫٬") or any(c.isspace() for c in candidate) or candidate.count(".") > 1:
        reason = "Ambiguous separators"
    else:
        reason = "Malformed reading"
    return candidate, confidence, reason, raw


def _large_change(a, b):
    # Symmetric so a lost digit and an extra digit get the same treatment.
    x, y = Decimal(a), Decimal(b)
    return x != y and 2 * abs(x - y) >= max(abs(x), abs(y))


def _corroborated(prior, middle, current, cutoff):
    # The current reading has already cleared the preset. Require an independent
    # pass on the other side as well, so promotions cannot propagate.
    # Preserve the old agreement rule for checkpoints with the previous cutoff.
    floor = {.99999: .9999, .9999: .995}.get(cutoff, CUTOFF[DESKTOP_MODEL]["lenient"])
    return (
        middle["reason"] == "Low confidence"
        and middle["confidence"] is not None
        and floor <= middle["confidence"] < cutoff
        and prior is not None
        and prior["status"] == "accepted"
        and prior["confidence"] >= cutoff
        and prior["candidate"] == middle["candidate"] == current["candidate"]
        and prior.get("ocrText") == middle.get("ocrText") == current.get("ocrText")
    )


def validate_neighbors(earlier, previous, current, preset, cutoff):
    """Flag jumps in current and return whether previous gained an acceptance.

    Arguments are consecutive samples within one second of each other, keyed
    by region. Only the middle sample can gain acceptance from agreement.
    """
    changed = False
    for rid, row in current.items():
        left = previous.get(rid)
        if not left or row["reason"] is not None:
            continue
        prior = earlier.get(rid)
        text = row["candidate"]
        if preset == "standard" and _corroborated(prior, left, row, cutoff):
            left.update(status="accepted", reason=None, value=text)
            changed = True
            continue

        # A borderline numeric candidate can expose a lost digit, but don't
        # flag the return to the prior accepted level after one suspect sample.
        if left["reason"] not in (None, "Low confidence", "Sudden change"):
            continue
        # Keep the existing high bar for using a pending sample as a jump reference.
        if left["confidence"] is None or (left["status"] == "pending" and left["confidence"] < .995):
            continue
        if left["status"] == "pending" and prior and prior["status"] == "accepted":
            if not _large_change(prior["candidate"], text):
                continue
        if _large_change(left["candidate"], text):
            row.update(status="pending", reason="Sudden change", value=None)
    return changed
