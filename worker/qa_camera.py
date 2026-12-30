"""Generate labeled 5 FPS monitor clips for desktop OCR QA.

Run `python -m worker.qa_camera NEW_DIRECTORY` in the Paddle environment.
Use the box in truth.json on frame zero and sample every frame on Standard.
Repeat clips marked track with tracking enabled. Labels are the displayed
values before obstruction; null denotes a blank or non-numeric symbol.
"""

import argparse
import json
import math
from pathlib import Path

import av
import cv2
import numpy as np


SIZE = (640, 360)
BOX = [240, 130, 400, 230]
INK = (78, 246, 151)
BG = (13, 19, 17)
FONT = cv2.FONT_HERSHEY_SIMPLEX
VALUES = "108 108 104 104 101 99 99 97 97 95 95 98 100 102 105 109 110 112 118 120".split()
TRACK = {"shake", "pan", "jump", "busy", "roll15", "oblique", "zoom", "combined", "dropout",
         "cover", "neighbor"}


def segments(image, value):
    strokes = [(3, 0, 27, 0), (30, 3, 30, 25), (30, 31, 30, 53), (3, 56, 27, 56),
               (0, 31, 0, 53), (0, 3, 0, 25), (3, 28, 27, 28)]
    masks = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"]
    for i, digit in enumerate(value):
        x = 320 - len(value) * 22 + 7 + i * 44
        for key, (a, b, c, d) in zip("abcdefg", strokes):
            if key in masks[int(digit)]:
                cv2.line(image, (x + a, 152 + b), (x + c, 152 + d), INK, 5, cv2.LINE_AA)


def monitor(value, case, i):
    image = np.full((360, 640, 3), 38, np.uint8)
    cv2.rectangle(image, (120, 55), (520, 305), BG, -1)
    cv2.rectangle(image, (231, 121), (409, 239), (105, 116, 108), 2)
    cv2.putText(image, "HR   bpm", (239, 110), FONT, .75, INK, 2, cv2.LINE_AA)
    cv2.putText(image, "SpO2", (430, 150), FONT, .65, (241, 196, 23), 2)
    cv2.putText(image, "98", (425, 211), FONT, 2, (241, 196, 23), 4, cv2.LINE_AA)
    cv2.polylines(image, [np.int32([[202, 261], [260, 261], [267, 246], [274, 281],
                                   [282, 261], [350, 261], [381, 252], [406, 261]])], False, INK, 2)
    scale, thickness = (1.65, 3) if case == "decimal" else (2.25, 5)
    w, h = cv2.getTextSize(value, FONT, scale, thickness)[0]
    if case == "segments":
        segments(image, value)
    else:
        cv2.putText(image, value, (320 - w // 2, 180 + h // 2), FONT, scale, INK, thickness, cv2.LINE_AA)
    if i % 2:
        if case in ("busy", "combined"):
            cv2.fillPoly(image, [np.int32([[210, 133], [226, 162], [194, 162]])], (4, 178, 255))
            cv2.putText(image, "!", (204, 159), FONT, .65, BG, 2)
        if case == "icon":
            cv2.circle(image, (254, 151), 11, (12, 78, 255), -1)
        if case == "cover":
            cv2.rectangle(image, (121, 142), (297, 226), (83, 106, 142), -1)
        if case == "symbols":
            cv2.putText(image, ["!", "+", "X", "--", "O"][i // 2 % 5],
                        (280, 205), FONT, 2, INK, 4, cv2.LINE_AA)
    return image


def render(case, i):
    value = VALUES[i % len(VALUES)]
    if case == "steady":
        value = ("120", "109", "104", "99", "110", "118")[i // 20]
    if case == "decimal":
        value = f"{36 + (i % 10) / 10:.1f}"
    if (case == "symbols" and i % 2) or (case == "dropout" and 2 <= i < 16):
        value = ""
    image = monitor(value, case, i)
    x = y = angle = 0
    scale = 1
    if case in ("shake", "combined"):
        x, y = round(25 * math.sin(i * 2.1)), round(17 * math.sin(i * 1.3))
    if case == "pan":
        x = -6 * i
    if case == "jump":
        x = -110 if 5 <= i < 15 else 0
    if case == "neighbor":
        x = -145 if 5 <= i < 15 else 0
        y = -20 if x else 0
    if case.startswith("roll"):
        angle = int(case[4:])
    if case == "combined":
        angle = 8 * math.sin(i * .6)
    if case == "zoom":
        scale = 1 + .02 * i
    if case in ("oblique", "steep"):
        # Project the monitor plane around its vertical axis, centered on the reading.
        theta = math.radians(45 if case == "oblique" else 65)
        center = np.array([[1, 0, 320], [0, 1, 180], [0, 0, 1]])
        projection = np.array([[math.cos(theta), 0, 0], [0, 1, 0], [math.sin(theta) / 360, 0, 1]])
        image = cv2.warpPerspective(image, center @ projection @ np.linalg.inv(center), SIZE)
    transform = cv2.getRotationMatrix2D((320, 180), angle, scale)
    transform[:, 2] += (x, y)
    image = cv2.warpAffine(image, transform, SIZE)
    if case == "blur":
        n = 1 + 2 * i
        image = cv2.blur(image, (n, 1))
    if case == "steady" and i % 2:
        image = cv2.blur(image, (i % 20, 1))
    if case == "glare":
        light = 255 * np.exp(-((np.arange(640) - 220 - 10 * i) / 27) ** 2)
        image = np.minimum(image + light[None, :, None], 255).astype(np.uint8)
    if case == "lowres":
        image = cv2.resize(cv2.resize(image, (96, 54), interpolation=cv2.INTER_AREA), SIZE)
    if case == "combined":
        image = cv2.blur(image, (7, 1))
    return image, value or None


def generate(root):
    root.mkdir(parents=True)
    manifest = {}
    for case in ("control", "shake", "pan", "jump", "busy", "icon", "cover", "symbols",
                 "roll15", "roll30", "oblique", "steep", "zoom", "blur", "glare", "lowres",
                 "decimal", "combined", "dropout", "neighbor", "segments", "steady"):
        labels = []
        with av.open(str(root / f"{case}.mp4"), "w") as output:
            stream = output.add_stream("libx264", rate=5)
            stream.width, stream.height = SIZE
            stream.pix_fmt = "yuv420p"
            for i in range(120 if case == "steady" else len(VALUES)):
                image, value = render(case, i)
                labels.append(value)
                output.mux(stream.encode(av.VideoFrame.from_ndarray(image, format="bgr24")))
            output.mux(stream.encode())
        manifest[case] = {"labels": labels, "track": case in TRACK}
    (root / "truth.json").write_text(json.dumps({"box": BOX, "clips": manifest}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New directory for videos and truth.json")
    generate(parser.parse_args().directory)
