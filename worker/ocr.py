import math
import os
from functools import cache

import numpy as np
from PIL import Image

if __package__:
    from .jobs import NUMBER
else:
    from jobs import NUMBER


DESKTOP_MODEL = "paddle-medium"

# CPU confidence scales differ substantially between engines.
CUTOFF = {
    "easyocr": {"lenient": .55, "standard": .75, "strict": .93},
    "paddle-small": {"lenient": .93, "standard": .9999, "strict": .99995},
    "paddle-medium": {"lenient": .995, "standard": .99999, "strict": .999995},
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


def read_region(reader, image, box, cutoff):
    crop = image.crop(box).convert("L")
    if crop.height < 64:
        scale = min(64 / crop.height, max(1, 1600 / crop.width))
        crop = crop.resize((round(crop.width * scale), round(crop.height * scale)), Image.Resampling.BICUBIC)
    detections = reader(np.asarray(crop))
    if not detections:
        return None, None, "No reading", False
    candidate = " ".join(text.strip() for text, _ in detections)
    confidence = min(float(score) for _, score in detections)
    confidence = confidence if math.isfinite(confidence) else None
    if len(detections) > 1:
        reason = "Multiple readings"
    elif any(mark in candidate for mark in ",’'，٫٬") or any(c.isspace() for c in candidate) or candidate.count(".") > 1:
        reason = "Ambiguous separators"
    elif not NUMBER.fullmatch(candidate):
        reason = "Malformed reading"
    elif confidence is None or confidence < cutoff:
        reason = "Low confidence"
    else:
        reason = None
    return candidate, confidence, reason, True
