import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Box } from "./video";

export type Frame = { time: number; width: number; height: number; image: string };
export type Video = {
  path: string; name: string; fps: number; variable: boolean; duration: number;
  lastTime: number; frames: number; first: Frame;
};
export type ImportProgress = { stage: "scan" | "preview"; fraction: number | null };
export type RegionName = { id: string; name: string };
export type Region = RegionName & { box: Box; referenceTime: number };
export type Overlay = RegionName & { box: Box; uncertain?: boolean; color?: string };
export type Preset = "lenient" | "standard" | "strict";
export const ocrModel = { id: "paddle-medium", name: "PP-OCRv6 Medium" } as const;
export const repositoryUrl = "https://github.com/azhou2003/heart-readr";
export const documentationUrl = "https://heartreadr.anjiezhou.dev";

export type Settings = {
  path: string; regions: (RegionName & { box: Box; referenceTime: number | null })[];
  size: [number, number]; preset: Preset;
  checkpointMinutes: number; showPreview: boolean;
} & ({ rate: number } | { interval: number });
export type TrackingPause = { sample: number; region: string; name: string; box: Box; frame: Frame; error?: string };
export type Progress = {
  count: number; total: number; fraction: number; remaining: number; eta: number | null;
  time?: number; image?: string; overlays?: Overlay[]; pause?: TrackingPause; loadingModel?: boolean;
};
export type Reading = {
  sample: number; region: string; time: number; candidate: string | null; ocrText?: string; confidence: number | null;
  reason: string | null; value: string | null;
  status: "pending" | "accepted" | "confirmed" | "corrected" | "unreadable";
  box: Box | null; trackingUncertain: boolean; hasFrame: boolean;
};
export type JobSummary = {
  id: string; name: string; created: number; complete: boolean; savedSamples: number; total: number;
  kind: "video" | "csv"; diskBytes: number; originalPath: string | null; model: string | null;
  pending: number;
};
export type Job = JobSummary & { size?: [number, number]; regions: RegionName[]; rows: Reading[] };

export const native = isTauri();
export const openRepository = () => invoke<void>("open_repository");
export const openDocumentation = () => invoke<void>("open_documentation");
export const openAppFolder = () => invoke<void>("open_app_folder");

export async function chooseVideo(defaultPath?: string, resume = false) {
  return open({ title: "Open local video", defaultPath, multiple: false,
    filters: resume ? undefined : [{ name: "Video", extensions: ["mp4", "mov"] }] });
}

export async function inspectVideo(path: string, onUpdate: (update: ImportProgress) => void): Promise<Video> {
  const onProgress = new Channel<ImportProgress>();
  onProgress.onmessage = onUpdate;
  try {
    return { ...(await invoke<Omit<Video, "path">>("inspect_video", { path, onProgress })), path };
  } finally {
    onProgress.onmessage = () => {};
  }
}

export function seek(path: string, time: number) {
  return invoke<Frame>("preview_frame", { path, time });
}

export function previewThumbnails(path: string, times: number[]) {
  return invoke<string[]>("preview_thumbnails", { path, times });
}

let playbackRequest = 0;

export function playPreview(path: string, time: number, onUpdate: (frame: Frame | null) => void) {
  const requestId = ++playbackRequest;
  const onFrame = new Channel<Frame | null>();
  onFrame.onmessage = onUpdate;
  return {
    finished: invoke<void>("play_preview", { path, time, requestId, onFrame }),
    stop: () => invoke<void>("stop_preview", { requestId }),
  };
}

export function processVideo(request: Settings | { id: string; path: string }, onUpdate: (update: Progress) => void) {
  const onProgress = new Channel<Progress>();
  onProgress.onmessage = onUpdate;
  return invoke<Job | JobSummary>("run_ocr", { request, onProgress });
}

export function respondToRun(correction: { sample: number; region: string; box: Box; time: number } | { stop: true }) {
  return invoke<void>("correct_region", { correction });
}

function jobAction<T>(action: string, request: object = {}) {
  return invoke<T>("jobs", { request: { action, ...request } });
}

export const listJobs = () => jobAction<JobSummary[]>("history");
export const loadJob = (id: string) => jobAction<Job>("job", { id });
export const deleteJob = (id: string) => jobAction<void>("delete", { id });
export const reviewFrame = (id: string, sample: number) => jobAction<string>("frame", { id, sample });
export const reviewReading = (id: string, row: Reading, value: string | null) =>
  jobAction<Pick<Reading, "value" | "status">>("review", { id, sample: row.sample, region: row.region, value });

export async function importCsv() {
  const path = await open({ title: "Import HeartReadr CSV", multiple: false,
    filters: [{ name: "CSV", extensions: ["csv"] }] });
  return path ? jobAction<Job>("import_csv", { path }) : null;
}

export async function saveCsv(job: Job, detailed: boolean) {
  const path = await save({
    title: `Export ${detailed ? "detailed" : "basic"} CSV`,
    defaultPath: `${job.name.replace(/\.[^.]+$/, "")}_${detailed ? "detailed" : "data"}.csv`,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  return path ? jobAction<{ name: string }>("export", { path, id: job.id, detailed }) : null;
}
