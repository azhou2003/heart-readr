"""Generate small labeled videos for local desktop QA without storing footage."""

import argparse
import csv
import json
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from .test_tracking import display_frame
from .test_worker import encode


def moving_display(output):
    frames = []
    for index in range(52):
        occluded = index < 12 or 16 <= index <= 18 or 24 <= index <= 36
        x = (141 if index >= 37 else 60) + index % 4 * 5
        y = 65 + index % 3 * 2
        image, _ = display_frame(x, y, None if occluded else ("456" if index % 2 else "123"))
        draw = ImageDraw.Draw(image)
        draw.rectangle((194, 3, 318, 62), fill="#151312", outline="#eecfa0", width=3)
        if index != 3:
            draw.text((205, 9), "-12.5", font=ImageFont.load_default(size=33), fill="white")
        frames.append((index, image))
    encode(output / "moving-dual.mp4", rate=2, frames=frames)
    shutil.copyfile(output / "moving-dual.mp4", output / "renamed.mp4")
    frames[-1][1].paste("red", (0, 20, 28, 60))
    encode(output / "changed.mp4", rate=2, frames=frames)


def rotated_vfr(path, encoder="libx264"):
    frames = []
    for index, pts in enumerate([0, 1, 5, 12, 23, 36, 47]):
        portrait = Image.new("RGB", (180, 320), "#151719")
        if index != 2:
            ImageDraw.Draw(portrait).text((51, 110), "123" if index < 3 else "456",
                                         font=ImageFont.load_default(size=43), fill="white")
        frames.append((pts, portrait.transpose(Image.Transpose.ROTATE_270)))
    encode(path, rate=30, frames=frames, rotation=90, encoder=encoder)


def numeric_cases(output):
    readings = ["123", "0", "-12.5", "35.6", "79", "98", "100", "-0.7", ".5", "1,234", "88",
                "-42", "000", "87.0", "", "0.01", "25.5", "12.34", "3 4", "1.2.3", "-5.2",
                "-123", "8", "0.9", "2,5", "555", "399", "2.1", "-0.25", "77"]
    regions = {"main": [24, 31, 167, 110], "aux": [179, 42, 302, 99]}
    frames = []
    with (output / "labels.csv").open("w", newline="") as source:
        writer = csv.writer(source)
        writer.writerow(["frame", "region", "reading"])
        for index, reading in enumerate(readings):
            image = Image.new("RGB", (320, 180), "#242c34")
            for column, (name, (left, top, right, bottom)) in enumerate(regions.items()):
                text = readings[(index + 8) % len(readings)] if column else reading
                face = ImageFont.load_default(size=(28, 34, 38, 44)[(index + column) % 4])
                crop = Image.new("RGB", (right - left, bottom - top), "#0c1219")
                ink = ("#eceded", "#99da6f", "#e3a8b0", "#4f7585", "#fbb661")[(index + column) % 5]
                ImageDraw.Draw(crop).text((7 + index % 4 * 3, 8 + index % 3 * 2), text, font=face, fill=ink)
                if index % 7 == 5:
                    crop = crop.filter(ImageFilter.GaussianBlur(1.4))
                if index % 11 == 7:
                    crop.paste("#151719", (0, 15, crop.width, 21))
                image.paste(crop, (left, top))
                writer.writerow([index, name, text])
            frames.append((index, image))
    encode(output / "numeric-edge-cases.mp4", rate=2, frames=frames)
    (output / "regions.json").write_text(json.dumps(regions))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory outside the repository")
    output = parser.parse_args().output
    output.mkdir(parents=True, exist_ok=False)
    moving_display(output)
    rotated_vfr(output / "portrait-vfr.mov")
    rotated_vfr(output / "portrait-vfr-hevc.mp4", encoder="libx265")
    rotated_vfr(output / "portrait-vfr-hevc.mov", encoder="libx265")
    numeric_cases(output)
