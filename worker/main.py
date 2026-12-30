"""JSON-in, newline-delimited JSON-out worker for the desktop app."""

import base64
import io
import json
import math
import os
import queue
import stat
import sys
import threading
from contextlib import contextmanager, redirect_stdout
from fractions import Fraction
from pathlib import Path
from time import monotonic, sleep

try:
    import av
    from PIL import Image
except ImportError as error:
    if __name__ == "__main__":
        print(json.dumps({"error": f"Python worker dependencies are missing: {error}"}), flush=True)
        sys.exit(1)
    raise


if __package__:
    from .jobs import Job, fingerprint, history, import_csv, run_lock, validate_names
else:
    from jobs import Job, fingerprint, history, import_csv, run_lock, validate_names

TIMESTAMP_ERROR = "This video has missing or unreliable source frame timestamps."
OUTPUT = sys.stdout


def emit(**message):
    print(json.dumps(message, allow_nan=False), file=OUTPUT, flush=True)


@contextmanager
def open_video(path):
    with av.open(path, mode="r") as video:
        brands = video.metadata.get("compatible_brands", "")
        brand = video.metadata.get("major_brand", "").strip()
        if "mov" not in video.format.name.split(",") or not (
            brand == "qt" or brand in {"isom", "avc1", "mp41", "mp42", "MSNV"}
            or "isom" in brands or "mp42" in brands
        ):
            raise ValueError("Choose an MP4 or MOV video.")
        if not video.streams.video:
            raise ValueError("This file does not contain a video track.")
        stream = video.streams.video[0]
        codec = stream.codec_context.name
        if codec not in {"h264", "hevc"}:
            raise ValueError(f"This video uses {codec}. Choose a recording encoded with H.264 or HEVC (H.265).")
        if not stream.time_base:
            raise ValueError(TIMESTAMP_ERROR)
        yield video, stream


def timeline(video, stream, report=None):
    # Decode order can differ from presentation order when there are B-frames.
    # Read the container's index without decoding the entire clip on import.
    packets = []
    total = stream.frames if report else 0
    next_update = monotonic() + 0.1
    for packet in video.demux(stream):
        if not packet.size or packet.is_discard:
            continue
        if packet.pts is None or packet.is_corrupt:
            raise ValueError(TIMESTAMP_ERROR)
        packets.append((packet.pts, packet.duration))
        if report and monotonic() >= next_update:
            fraction = len(packets) / total if total and len(packets) < total else None
            report({"stage": "scan", "fraction": fraction})
            next_update = monotonic() + 0.1
    packets.sort()
    if not packets:
        raise ValueError(TIMESTAMP_ERROR)
    stamps = [pts for pts, _ in packets]
    if any(b <= a for a, b in zip(stamps, stamps[1:])):
        raise ValueError(TIMESTAMP_ERROR)
    last_duration = packets[-1][1]
    if not last_duration and stream.duration and stream.start_time is not None:
        last_duration = stream.start_time + stream.duration - stamps[-1]
    end = stamps[-1] + max(last_duration or 0, 0)
    span = end - stamps[0]
    if span <= 0:
        raise ValueError(TIMESTAMP_ERROR)
    nominal = stream.base_rate or stream.average_rate
    # Allow a tick of rounding error in the timestamp clock of a CFR source.
    variable = not nominal or any(
        abs(Fraction(pts - stamps[0]) * stream.time_base * nominal - index)
        > stream.time_base * nominal
        for index, pts in enumerate(stamps)
    )
    fps = Fraction(len(stamps), 1) / (span * stream.time_base) if variable else nominal
    return stamps, float(span * stream.time_base), float(fps), variable


def frame_image(frame):
    image = frame.to_image()
    return upright(image, frame.rotation)


def upright(image, rotation):
    if not rotation:
        return image
    transpose = {
        90: Image.Transpose.ROTATE_90,
        180: Image.Transpose.ROTATE_180,
        270: Image.Transpose.ROTATE_270,
    }.get(rotation % 360)
    if transpose is None:
        raise ValueError("This video uses an unsupported display rotation.")
    return image.transpose(transpose)


def jpeg_bytes(image, max_size=None):
    if max_size:
        image = image.copy()
        image.thumbnail(max_size)
    output = io.BytesIO()
    image.save(output, "JPEG", quality=90)
    return output.getvalue()


def jpeg(image, max_size=None):
    return base64.b64encode(jpeg_bytes(image, max_size)).decode("ascii")


def frame_info(frame, origin, time_base, max_size=(1280, 900)):
    if frame.pts is None or frame.is_corrupt:
        raise ValueError(TIMESTAMP_ERROR)
    image = frame_image(frame)
    return {
        "time": float((frame.pts - origin) * time_base),
        "width": image.width,
        "height": image.height,
        "image": jpeg(image, max_size),
    }


def inspect(path, report=None):
    if report:
        report({"stage": "scan", "fraction": None})
    with open_video(path) as (video, stream):
        stamps, duration, fps, variable = timeline(video, stream, report)
    if report:
        report({"stage": "preview", "fraction": None})
    with open_video(path) as (video, stream):
        frame = next(video.decode(stream), None)
        if frame is None or frame.pts != stamps[0]:
            raise ValueError(TIMESTAMP_ERROR)
        first = frame_info(frame, stamps[0], stream.time_base)
        return {
            "name": Path(path).name,
            "fps": fps,
            "variable": variable,
            "duration": duration,
            "lastTime": float((stamps[-1] - stamps[0]) * stream.time_base),
            "frames": len(stamps),
            "first": first,
        }


def preview(path, seconds):
    with open_video(path) as (video, stream):
        frame, origin = seek_frame(video, stream, seconds)
        return frame_info(frame, origin, stream.time_base)


def thumbnails(path, times):
    images = []
    for seconds in times:
        with open_video(path) as (video, stream):
            frame, _ = seek_frame(video, stream, seconds)
            images.append(jpeg(frame_image(frame), (192, 108)))
    return images


def play_preview(path, seconds, report):
    with open_video(path) as (video, stream):
        first = next(video.decode(stream), None)
        if first is None or first.pts is None or first.is_corrupt:
            raise ValueError(TIMESTAMP_ERROR)
        origin = first.pts
        time_base = stream.time_base
        video.seek(origin + round(seconds / float(time_base)), stream=stream, backward=True)
        start = monotonic()
        last_time = None
        for frame in video.decode(stream):
            if frame.pts is None or frame.is_corrupt:
                raise ValueError(TIMESTAMP_ERROR)
            current = float((frame.pts - origin) * time_base)
            if current < seconds:
                continue
            delay = current - seconds - (monotonic() - start)
            if last_time is not None and (current - last_time < 0.033 or delay < -0.15):
                continue
            sleep(max(0, delay))
            report(frame_info(frame, origin, time_base, (640, 480)))
            last_time = current
        if last_time is not None and last_time != current:
            sleep(max(0, current - seconds - (monotonic() - start)))
            report(frame_info(frame, origin, time_base, (640, 480)))


def seek_frame(video, stream, seconds):
    first = next(video.decode(stream), None)
    if first is None or first.pts is None or first.is_corrupt:
        raise ValueError(TIMESTAMP_ERROR)
    origin = first.pts
    if seconds == 0:
        return first, origin
    target = origin + round(seconds / float(stream.time_base))
    video.seek(target, stream=stream, backward=True, any_frame=False)
    previous = None
    for frame in video.decode(stream):
        if frame.pts is None or frame.is_corrupt:
            raise ValueError(TIMESTAMP_ERROR)
        if frame.pts >= target:
            nearest = frame if previous is None or frame.pts - target < target - previous.pts else previous
            return nearest, origin
        previous = frame
    if previous is not None:
        return previous, origin
    raise ValueError("Could not decode a frame at this point in the video.")


def validate_box(box, size):
    if not isinstance(box, list) or len(box) != 4 or any(type(coordinate) is not int for coordinate in box):
        raise ValueError("Draw a region on the source preview first.")
    left, top, right, bottom = box
    if min(left, top) < 0 or right > size[0] or bottom > size[1] or right - left < 2 or bottom - top < 2:
        raise ValueError("Draw a box at least two source pixels wide and high inside the frame.")


def tracking_reference(path, size, box, seconds):
    if __package__:
        from .tracking import RegionTracker
    else:
        from tracking import RegionTracker

    validate_box(box, size)
    if not isinstance(seconds, (int, float)) or not math.isfinite(seconds) or seconds < 0:
        raise ValueError("Choose a valid reference frame.")
    with open_video(path) as (video, stream):
        frame, origin = seek_frame(video, stream, seconds)
        image = frame_image(frame)
        if list(image.size) != size:
            raise ValueError("The size of the reference frame does not match the source video.")
        return RegionTracker(image, box, (frame.pts - origin) * stream.time_base)


def input_chunks(fd):
    # A pending synchronous Windows pipe read can stall NumPy's native import
    # on the main thread. Only read bytes already available to this sole reader.
    if os.name == "nt" and stat.S_ISFIFO(os.fstat(fd).st_mode):
        import _winapi
        import msvcrt

        handle = msvcrt.get_osfhandle(fd)
        while True:
            try:
                available, _ = _winapi.PeekNamedPipe(handle, 0)
                if not available:
                    sleep(.02)
                    continue
                chunk = os.read(fd, min(available, 65536))
            except BrokenPipeError:
                return
            if not chunk:
                return
            yield chunk
    else:
        while chunk := os.read(fd, 65536):
            yield chunk


class Controls:
    """Read desktop commands while OCR runs without blocking the decoding loop."""
    def __init__(self):
        self.messages = queue.SimpleQueue()
        self.run_token = None
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        pending = bytearray()
        try:
            for chunk in input_chunks(sys.stdin.fileno()):
                first, *rest = chunk.split(b"\n")
                pending.extend(first)
                for part in rest:
                    self.messages.put(bytes(pending))
                    pending = bytearray(part)
            if pending:
                self.messages.put(bytes(pending))
        except Exception as error:
            self.messages.put(error)
        finally:
            self.messages.put(None)

    def receive(self, blocking=True):
        message = self.messages.get(block=blocking)
        if isinstance(message, Exception):
            raise RuntimeError(f"Could not read desktop commands: {message}") from message
        return message

    def receive_control(self, blocking=False):
        while True:
            try:
                message = self.receive(blocking)
            except queue.Empty:
                return None
            if message is None:
                self.messages.put(None)
                if blocking or self.run_token is not None:
                    raise BrokenPipeError
                return None
            command = json.loads(message)
            # Ignore a stop that arrived after its run finished.
            if "action" not in command and command.get("runToken") == self.run_token:
                return command

    def stop_requested(self):
        return (self.receive_control() or {}).get("stop") is True


def round_frame(value):
    whole = math.floor(value)
    return whole + (value - whole >= 0.5)


def settings(request, count, source_hash, fps):
    if __package__:
        from .ocr import CUTOFF, DESKTOP_MODEL
    else:
        from ocr import CUTOFF, DESKTOP_MODEL

    if "rate" in request:
        rate = request["rate"]
        if type(rate) is not int or not 1 <= rate <= max(1, round_frame(fps)):
            raise ValueError("Choose a supported whole-number sampling rate.")
        interval = max(1, fps / rate)
    else:
        interval = request["interval"]
        if type(interval) is not int or interval < 1:
            raise ValueError("Choose a whole-number frame interval.")
    regions = request["regions"]
    validate_names([region["name"] for region in regions])
    if len({region["id"] for region in regions}) != len(regions):
        raise ValueError("Region IDs must be distinct.")
    for region in regions:
        validate_box(region["box"], request["size"])
    if request["checkpointMinutes"] not in (5, 10, 15, 20, 25, 30):
        raise ValueError("Choose a valid checkpoint interval.")
    try:
        cutoff = CUTOFF[DESKTOP_MODEL][request["preset"]]
    except KeyError as error:
        raise ValueError("Choose a supported review preset.") from error
    # Round half up, but always sample the first frame.
    total = max(1, round_frame(count / interval))
    return {
        **{key: request[key] for key in ("size", "preset", "checkpointMinutes", "showPreview")},
        "interval": interval,
        "regions": [{**region, "name": region["name"].strip()} for region in regions],
        "kind": "video", "path": str(Path(request["path"]).resolve()), "fingerprint": source_hash,
        "total": total, "cutoff": cutoff, "model": DESKTOP_MODEL,
    }


def run(request, controls):
    if __package__:
        from .ocr import DESKTOP_MODEL
    else:
        from ocr import DESKTOP_MODEL

    root, path = request["root"], request["path"]
    with run_lock(root):
        with open_video(path) as (video, stream):
            stamps, duration, fps, _ = timeline(video, stream)
            timeline_data = stamps, duration, stream.time_base
        if request.get("id"):
            job = Job(root, request["id"])
            prepared = None
        else:
            meta = settings(request, len(stamps), fingerprint(path), fps)
            prepared = {
                region["id"]: tracking_reference(path, meta["size"], region["box"], region["referenceTime"])
                for region in meta["regions"] if region["referenceTime"] is not None
            }
            job = Job.create(root, meta)
        with job:
            meta, complete, next_sample, runtime = job.meta()
            if complete or meta["kind"] != "video":
                raise ValueError("This job does not have a resumable checkpoint.")
            if meta["model"] != DESKTOP_MODEL:
                raise ValueError("This checkpoint used an older OCR model. Start a new run with PP-OCRv6 Medium.")
            if request.get("id") and fingerprint(path) != meta["fingerprint"]:
                raise ValueError("This file does not match the original video. Choose an unchanged copy.")
            return process(job, path, meta, next_sample, runtime, controls, timeline_data, prepared)


def process(job, path, meta, next_sample, runtime, controls, timeline_data, prepared=None):
    if __package__:
        from .ocr import CUTOFF, DESKTOP_MODEL, desktop_reader, read_region, validate_neighbors
    else:
        from ocr import CUTOFF, DESKTOP_MODEL, desktop_reader, read_region, validate_neighbors

    interval, size, count = meta["interval"], meta["size"], meta["total"]
    cutoff = meta.get("cutoff", CUTOFF[DESKTOP_MODEL][meta["preset"]])
    regions = {region["id"]: region for region in meta["regions"]}
    references = runtime.get("references", {
        rid: {"box": region["box"], "time": region["referenceTime"]}
        for rid, region in regions.items() if region["referenceTime"] is not None
    })
    paused = runtime.get("paused", [])
    trackers = prepared if prepared is not None else {}

    def checkpoint(complete=False):
        job.checkpoint(next_sample, {"references": references, "paused": paused, "tracking": {
            rid: tracker.snapshot() for rid, tracker in trackers.items()
        }}, complete)
        return job.load() if complete else job.summary()

    def correct(image, stamp, update):
        while paused:
            rid = paused[0]
            pause = {"sample": next_sample - 1, "region": rid, "name": regions[rid]["name"],
                     "box": trackers[rid].box, "frame": {
                         "time": float(stamp), "width": size[0], "height": size[1],
                         "image": jpeg(image, (1280, 900)),
                     }}
            while True:
                emit(progress={**update, "pause": pause})
                correction = controls.receive_control(blocking=True)
                if correction.get("stop") is True:
                    return False
                try:
                    if (correction["sample"], correction["region"]) != (next_sample - 1, rid):
                        raise ValueError("This correction is for a different region or sample.")
                    reference = {"box": correction["box"], "time": correction["time"]}
                    trackers[rid] = tracking_reference(path, size, reference["box"], reference["time"])
                except (KeyError, TypeError, ValueError, av.FFmpegError) as error:
                    pause["error"] = str(error)
                    continue
                references[rid] = reference
                paused.pop(0)
                checkpoint()
                break
        return True

    stamps, duration, unit = timeline_data
    sample_index = round_frame(next_sample * interval)
    start_index = min(sample_index, len(stamps) - 1)
    update = {"count": next_sample, "total": count, "fraction": next_sample / count,
              "remaining": duration - float((stamps[start_index] - stamps[0]) * unit), "eta": None}
    emit(progress=update)
    if controls.stop_requested():
        return job.summary()
    if prepared is None:
        for rid, ref in references.items():
            trackers[rid] = tracking_reference(path, size, ref["box"], ref["time"])
            if rid in runtime.get("tracking", {}):
                trackers[rid].restore(runtime["tracking"][rid])
    if paused:
        stamp = (stamps[round_frame((next_sample - 1) * interval)] - stamps[0]) * unit
        with open_video(path) as (video, stream):
            frame, _ = seek_frame(video, stream, float(stamp))
            if not correct(frame_image(frame), stamp, update):
                return checkpoint()

    started = monotonic()
    if desktop_reader.cache_info().currsize == 0:
        emit(progress={**update, "loadingModel": True})
    reader = desktop_reader()
    saved_at = updated = started
    first_sample = next_sample
    recent = job.recent_samples(next_sample)
    sampled_preview = None
    with open_video(path) as (video, stream):
        decoded = 0
        for index, frame in enumerate(video.decode(stream)):
            if index >= len(stamps) or frame.pts != stamps[index] or frame.is_corrupt:
                raise ValueError(TIMESTAMP_ERROR)
            decoded += 1
            if controls.stop_requested():
                return checkpoint()
            stamp = (frame.pts - stamps[0]) * unit
            if next_sample < count and index == sample_index:
                image = frame_image(frame)
                if list(image.size) != size:
                    raise ValueError("The source frame size changed.")
                rows = []
                for rid, region in regions.items():
                    tracker = trackers.get(rid)
                    located = tracker.locate(image, stamp) if tracker else region["box"]
                    uncertain = located is None
                    box = tracker.box if uncertain else located
                    candidate, confidence, reason, raw = read_region(reader, image, box, cutoff)
                    detected = raw is not None
                    if uncertain:
                        candidate, confidence, reason, raw = None, None, "Tracking uncertain", None
                    rows.append({
                        "region": rid, "candidate": candidate, "confidence": confidence,
                        **({"ocrText": raw} if raw != candidate else {}),
                        "reason": reason, "value": None if reason else candidate,
                        "status": "pending" if reason else "accepted", "box": box,
                        "trackingUncertain": uncertain,
                    })
                    if tracker and tracker.lost(stamp, not uncertain, detected) and next_sample + 1 < count:
                        paused.append(rid)
                source_stamp = f"{float(frame.pts * unit):.12f}".rstrip("0").rstrip(".")
                current = {row["region"]: row for row in rows}
                if recent and float(source_stamp) - recent[-1][0] <= 1:
                    previous = recent[-1][1]
                    earlier = recent[0][1] if len(recent) == 2 and recent[1][0] - recent[0][0] <= 1 else {}
                    if validate_neighbors(earlier, previous, current, meta["preset"], cutoff):
                        job.update_agreement(next_sample - 1, list(previous.values()))
                recent = recent[-1:] + [(float(source_stamp), current)]
                evidence = jpeg_bytes(image) if any(row["reason"] for row in rows) else None
                job.append(next_sample, source_stamp, rows, evidence)
                next_sample += 1
                sample_index = round_frame(next_sample * interval)
                if meta["showPreview"]:
                    sampled_preview = (image, stamp, [{
                        "id": row["region"], "name": regions[row["region"]]["name"],
                        "box": row["box"], "uncertain": row["trackingUncertain"],
                    } for row in rows])
            now = monotonic()
            if now - saved_at >= meta["checkpointMinutes"] * 60 or paused:
                checkpoint()
                saved_at = now
            if paused or now - updated >= .5 or decoded == len(stamps):
                fraction = decoded / len(stamps)
                update = {"count": next_sample, "total": count, "fraction": fraction,
                          "remaining": max(0, duration - float(stamp)) if fraction < 1 else 0,
                          "eta": (now - started) * (count - next_sample) / max(1, next_sample - first_sample)}
                if paused:
                    if not correct(image, stamp, update):
                        return checkpoint()
                    started += monotonic() - now
                    saved_at = now = monotonic()
                if sampled_preview:
                    shown, shown_time, overlays = sampled_preview
                    update.update(image=jpeg(shown, (960, 540)), time=float(shown_time), overlays=overlays)
                    sampled_preview = None
                emit(progress=update)
                updated = now
        if decoded != len(stamps):
            raise ValueError(TIMESTAMP_ERROR)
    return checkpoint(complete=True)


def job_action(request):
    action, root = request["action"], request["root"]
    if action == "history":
        return history(root)
    if action == "import_csv":
        return import_csv(root, request["path"])
    if action == "delete":
        with run_lock(root):
            with Job(root, request["id"]) as job:
                file = job.file
            file.unlink()
        return None
    with Job(root, request["id"]) as job:
        if action == "job":
            return job.load()
        if action == "frame":
            return job.frame(request["sample"])
        if action == "review":
            return job.review(request["sample"], request["region"], request["value"])
        if action == "export":
            return job.export(request["path"], request["detailed"])
        raise ValueError("Unknown desktop action.")


def dispatch(request, controls):
    try:
        action = request["action"]
        if action == "inspect":
            result = inspect(request["path"], lambda update: emit(progress=update))
        elif action == "preview":
            result = preview(request["path"], request["time"])
        elif action == "thumbnails":
            result = thumbnails(request["path"], request["times"])
        elif action == "play_preview":
            result = play_preview(request["path"], request["time"], lambda frame: emit(progress=frame))
        elif action == "run":
            result = run(request, controls)
        else:
            result = job_action(request)
        emit(result=result)
    except (BrokenPipeError, KeyboardInterrupt):
        raise
    except ImportError as error:
        emit(error=f"Python worker dependencies are missing: {error}")
    except Exception as error:
        emit(error=str(error) or type(error).__name__)


def main():
    persistent = "--serve" in sys.argv[1:]
    controls = Controls()
    try:
        with redirect_stdout(sys.stderr):
            while (message := controls.receive()) is not None:
                request = json.loads(message)
                if "action" not in request:
                    continue
                controls.run_token = request.get("runToken")
                dispatch(request, controls)
                if not persistent:
                    return
    except RuntimeError as error:
        emit(error=str(error))
    except BrokenPipeError:
        return


if __name__ == "__main__":
    main()
