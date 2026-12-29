import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Camera, Pause, Play, SkipBack, Video as VideoIcon } from "lucide-react";
import { playPreview, previewThumbnails, type Frame, type Overlay, type Video } from "./desktop";
import { clock, makeBox, sourcePoint, type Box, type Point } from "./video";

type PreviewProps = {
  frame: Frame;
  box?: Box | null;
  name?: string;
  uncertain?: boolean;
  overlays?: Overlay[];
  drawing?: boolean;
  onDraw?: (box: Box) => void;
};

export function Preview({ frame, box, name = "", uncertain, overlays = [], drawing, onDraw }: PreviewProps) {
  const drag = useRef<{ start: Point; pointer: number } | null>(null);
  const [outline, setOutline] = useState<Box | null>(null);
  const map = (event: PointerEvent<HTMLDivElement>, clamp = false) =>
    sourcePoint(event.currentTarget.getBoundingClientRect(), frame, { x: event.clientX, y: event.clientY }, clamp);
  const clear = () => {
    drag.current = null;
    setOutline(null);
  };
  const visible = [...overlays, ...(box && !outline ? [{ id: "-box", name, box, uncertain }] : []),
    ...(outline ? [{ id: "-outline", name: "", box: outline, uncertain: true }] : [])];
  // The wrapper and the pointer mapping both use the full upright source size.
  const ratio = frame.width / frame.height;
  return (
    <div
      className={`film${drawing ? " drawing" : ""}`}
      onPointerDown={event => {
        if (!drawing || event.button !== 0 || drag.current) return;
        const start = map(event);
        if (!start) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { start, pointer: event.pointerId };
      }}
      onPointerMove={event => {
        if (drag.current?.pointer === event.pointerId) {
          setOutline(makeBox(drag.current.start, map(event, true)!));
        }
      }}
      onPointerUp={event => {
        if (drag.current?.pointer !== event.pointerId) return;
        onDraw?.(makeBox(drag.current.start, map(event, true)!));
        clear();
      }}
      onLostPointerCapture={clear}
      onPointerCancel={clear}
      onKeyDown={event => { if (event.key === "Escape") clear(); }}
    >
      <div className="frame-content" style={{ width: `min(100cqw, ${ratio * 100}cqh)`, aspectRatio: ratio }}>
        <img src={`data:image/jpeg;base64,${frame.image}`} alt={`Source frame at ${clock(frame.time)}`} draggable={false} />
        {visible.map(({ id, name, box: active, uncertain, color }: Overlay) => (
          <div key={id} className={[
            "region-box", uncertain && "outline",
            active[1] < frame.height * .12 && (active[3] > frame.height * .88 ? "label-inside" : "label-below"),
            active[0] > frame.width * .58 && "label-right",
          ].filter(Boolean).join(" ")} style={{
            "--box": color,
            left: `${active[0] / frame.width * 100}%`,
            top: `${active[1] / frame.height * 100}%`,
            width: `${(active[2] - active[0]) / frame.width * 100}%`,
            height: `${(active[3] - active[1]) / frame.height * 100}%`,
          } as CSSProperties}>
            {name && <><span>{uncertain ? `${name} · last known position` : name}</span><i /><i /><i /><i /></>}
          </div>
        ))}
      </div>
      {drawing && <span className="draw-hint">Drag a box around one numeric display</span>}
    </div>
  );
}

export function SourcePreview({
  video, frame, position, seeking, onSeek, onPlaybackFrame, onError, busy, timelineNote, ...preview
}: Omit<PreviewProps, "frame"> & {
  video: Video; frame: Frame; position: number; seeking: boolean; onSeek: (time: number) => void;
  onPlaybackFrame: (frame: Frame) => void; onError: (message: string) => void; busy: boolean;
  timelineNote?: string;
}) {
  const [playing, setPlaying] = useState(false);
  const playback = useRef<ReturnType<typeof playPreview> | null>(null);
  const [thumbnails, setThumbnails] = useState<{ video: Video; images: string[] } | null>(null);

  useEffect(() => {
    if (!video.lastTime) return;
    let active = true;
    previewThumbnails(video.path, [0.25, 0.5, 0.75, 1].map(fraction => fraction * video.lastTime))
      .then(images => { if (active) setThumbnails({ video, images }); }, () => {});
    return () => { active = false; };
  }, [video]);

  useEffect(() => () => {
    const current = playback.current;
    playback.current = null;
    void current?.stop().catch(() => {});
  }, []);

  useEffect(() => {
    if (busy || preview.drawing) pause();
  }, [busy, preview.drawing]);

  function pause() {
    const current = playback.current;
    if (!current) return;
    playback.current = null;
    setPlaying(false);
    void current.stop().catch(issue => onError(String(issue)));
  }

  function jump(time: number) {
    pause();
    onSeek(time);
  }

  function togglePlayback() {
    if (playback.current) {
      pause();
      return;
    }
    const start = frame.time >= video.lastTime ? 0 : frame.time;
    const run = playPreview(video.path, start, next => {
      if (playback.current !== run) return;
      if (next) onPlaybackFrame(next);
      else {
        playback.current = null;
        setPlaying(false);
      }
    });
    playback.current = run;
    setPlaying(true);
    void run.finished.catch(issue => {
      if (playback.current === run) {
        playback.current = null;
        setPlaying(false);
        onError(String(issue));
      }
    });
  }

  return <>
    <section className="studio-player" aria-label="Source preview">
      <div className="deck-caption"><span><VideoIcon /> Source preview</span>
        {seeking ? <span role="status">Loading frame…</span> : <span>{clock(frame.time)}</span>}</div>
      <Preview frame={frame} {...preview} drawing={preview.drawing && !seeking && !playing} />
      <div className="transport mono">
        <button className="icon-button" aria-label="First frame" disabled={busy} onClick={() => jump(0)}><SkipBack /></button>
        <button className="icon-button" aria-label={playing ? "Pause preview" : "Play preview"}
          disabled={busy || seeking || preview.drawing || !video.lastTime}
          onClick={togglePlayback}>{playing ? <Pause /> : <Play />}</button>
        <span>{clock(position)}</span>
        <input type="range" min="0" max={video.lastTime} step="any" value={position}
          aria-label="Scrub source video" aria-valuetext={clock(position)} disabled={busy || !video.lastTime}
          onChange={event => jump(event.currentTarget.valueAsNumber)} />
        <span>{clock(video.duration)}</span>
      </div>
    </section>
    <section className="clip-strip" aria-label="Source timeline">
      <div className="deck-caption"><span>Source timeline</span>{timelineNote && <span>{timelineNote}</span>}</div>
      <div className="timeline-jumps">
        {(video.lastTime ? [0, 0.25, 0.5, 0.75, 1] : [0]).map((fraction, index) => {
          const target = video.lastTime * fraction;
          const image = index === 0 ? video.first.image : thumbnails?.video === video ? thumbnails.images[index - 1] : undefined;
          return <button className="button secondary mono" key={fraction} disabled={busy}
            aria-label={`Seek to ${clock(target)}`} onClick={() => jump(target)}>
            <span className="timeline-thumbnail">{image && <img src={`data:image/jpeg;base64,${image}`} alt="" />}</span>
            <span>{clock(target)}</span>
          </button>;
        })}
      </div>
    </section>
  </>;
}

export function BlankFrame({ children }: { children: string }) {
  return <div className="blank-frame"><Camera size={30} /><p>{children}</p></div>;
}
