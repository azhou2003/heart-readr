import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Camera, SkipBack, Video as VideoIcon } from "lucide-react";
import type { Frame, Overlay, Video } from "./desktop";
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
  video, frame, position, seeking, onSeek, timelineNote, ...preview
}: Omit<PreviewProps, "frame"> & {
  video: Video; frame: Frame; position: number; seeking: boolean; onSeek: (time: number) => void;
  timelineNote?: string;
}) {
  return <>
    <section className="studio-player" aria-label="Source preview">
      <div className="deck-caption"><span><VideoIcon /> Source preview</span>
        {seeking ? <span role="status">Loading frame…</span> : <span>{clock(frame.time)}</span>}</div>
      <Preview frame={frame} {...preview} drawing={preview.drawing && !seeking} />
      <div className="transport mono">
        <button className="icon-button" aria-label="First frame" onClick={() => onSeek(0)}><SkipBack /></button>
        <span>{clock(position)}</span>
        <input type="range" min="0" max={video.lastTime} step="any" value={position}
          aria-label="Scrub source video" aria-valuetext={clock(position)} disabled={!video.lastTime}
          onChange={event => onSeek(event.currentTarget.valueAsNumber)} />
        <span>{clock(video.duration)}</span>
      </div>
    </section>
    <section className="clip-strip" aria-label="Source timeline">
      <div className="deck-caption"><span>Source timeline</span>{timelineNote && <span>{timelineNote}</span>}</div>
      <div className="timeline-jumps">
        {[0, .25, .5, .75, 1].map(fraction => (
          <button className="button secondary mono" key={fraction} onClick={() => onSeek(video.lastTime * fraction)}>
            {clock(video.lastTime * fraction)}
          </button>
        ))}
      </div>
    </section>
  </>;
}

export function BlankFrame({ children }: { children: string }) {
  return <div className="blank-frame"><Camera size={30} /><p>{children}</p></div>;
}
