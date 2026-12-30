export type Point = { x: number; y: number };
export type Box = [left: number, top: number, right: number, bottom: number];
type Rect = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };

export function fittedRect(view: Rect, source: Size): Rect {
  const scale = Math.min(view.width / source.width, view.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    left: view.left + (view.width - width) / 2,
    top: view.top + (view.height - height) / 2,
    width,
    height,
  };
}

export function sourcePoint(view: Rect, source: Size, point: Point, clamp = false): Point | null {
  const image = fittedRect(view, source);
  const x = (point.x - image.left) / image.width;
  const y = (point.y - image.top) / image.height;
  if (!clamp && (x < 0 || x > 1 || y < 0 || y > 1)) return null;
  return {
    x: Math.max(0, Math.min(1, x)) * source.width,
    y: Math.max(0, Math.min(1, y)) * source.height,
  };
}

export function makeBox(start: Point, end: Point): Box {
  return [
    Math.floor(Math.min(start.x, end.x)),
    Math.floor(Math.min(start.y, end.y)),
    Math.ceil(Math.max(start.x, end.x)),
    Math.ceil(Math.max(start.y, end.y)),
  ];
}

export function maxSamplingRate(fps: number): number {
  return Math.max(1, Math.round(fps));
}

export function samplingInterval(fps: number, rate: number): number {
  return Math.max(1, fps / rate);
}

export function sampledFrameCount(frames: number, interval: number): number {
  return Math.max(1, Math.round(frames / interval));
}

export function rateLabel(fps: number, rate: number, variable: boolean): string {
  const interval = samplingInterval(fps, rate);
  const cadence = interval === 1 ? " · every frame"
    : Number.isInteger(interval) ? ` · every ${interval} frames` : "";
  return `${variable || rate > fps ? "≈ " : ""}${rate} ${rate === 1 ? "reading" : "readings"}/sec${cadence}`;
}

export function clock(seconds: number): string {
  const hundredths = Math.round(Math.abs(seconds) * 100);
  const minutes = Math.floor(hundredths / 6000);
  const part = (n: number) => String(n).padStart(2, "0");
  return `${seconds < 0 ? "−" : ""}${part(minutes)}:${part(Math.floor(hundredths / 100) % 60)}.${part(hundredths % 100)}`;
}
