"use client";

import { useEffect, useRef, useState } from "react";

const stages = [
  {
    label: "Open & select",
    video: "/previews/select.mp4",
    poster: "/previews/select.webp",
    title: "Open a video and select the displays.",
    description: "Scrub to a clear frame, then draw a box around each number you want HeartReadr to read. Name the regions so you can identify them in the CSV.",
  },
  {
    label: "Process",
    video: "/previews/process.mp4",
    poster: "/previews/process.webp",
    title: "Run OCR on the selected regions.",
    description: "Watch the progress as HeartReadr reads your video on your computer. Use Save and stop to write a checkpoint if you want to resume later.",
  },
  {
    label: "Review",
    video: "/previews/review.mp4",
    poster: "/previews/review.webp",
    title: "Review the readings that need a second look.",
    description: "See the source frame for each flagged value. Confirm the reading, correct it, or mark it unreadable before exporting.",
  },
  {
    label: "Export CSV",
    video: "/previews/export.mp4",
    poster: "/previews/export.webp",
    title: "Save your timestamped CSV.",
    description: "Choose a basic CSV for the readings, or a detailed CSV that adds OCR confidence and review status. Pick where to save it.",
  },
];

export default function Walkthrough() {
  const carousel = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const autoStarted = useRef<HTMLVideoElement | null>(null);
  const [index, setIndex] = useState(0);
  const [rotation, setRotation] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [inView, setInView] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [visible, setVisible] = useState(false);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => {
      setMotionAllowed(!motion.matches);
      setRotation(!motion.matches);
      if (motion.matches && autoStarted.current === video.current) video.current?.pause();
    };
    const updateVisibility = () => setVisible(!document.hidden);
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(carousel.current!);
    updateMotion();
    updateVisibility();
    motion.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    const player = video.current;
    if (!player || autoStarted.current === player || !inView || !visible || !(motionAllowed || rotation)) return;
    autoStarted.current = player;
    void player.play().catch(() => {
      // The native controls remain available when autoplay is blocked.
    });
  }, [index, inView, visible, motionAllowed, rotation]);

  useEffect(() => {
    if (!ended || !rotation || !inView || hovering || !visible) return;
    const timer = window.setTimeout(() => {
      setEnded(false);
      setIndex((current) => (current + 1) % stages.length);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [ended, rotation, inView, hovering, visible]);

  function choose(next: number) {
    setRotation(false);
    if (next === index) return;
    setEnded(false);
    setIndex((next + stages.length) % stages.length);
  }

  function toggleRotation() {
    if (!rotation && video.current?.paused && !video.current.ended) {
      void video.current.play().catch(() => {});
    }
    setRotation(!rotation);
  }

  const stage = stages[index];
  const rotationLabel = rotation ? "Pause automatic rotation" : "Start automatic rotation";

  return (
    <div ref={carousel} className="carousel" role="region" aria-roledescription="carousel" aria-label="HeartReadr workflow"
      onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
      onFocusCapture={(event) => { if (!event.target.closest(".rotation")) setRotation(false); }}>
      <div className="carousel-controls">
        <button type="button" className="icon-control rotation" aria-label={rotationLabel} title={rotationLabel}
          onClick={toggleRotation}>{rotation ? "Ⅱ" : "▶"}</button>
        <div className="stages" role="group" aria-label="Choose a stage">
          {stages.map(({ label }, position) => (
            <button key={label} type="button" aria-pressed={position === index} onClick={() => choose(position)}>
              <span aria-hidden="true">0{position + 1}</span> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="slide" aria-live={rotation ? "off" : "polite"}>
        <div className="slide-art">
          <video key={stage.video} ref={video} src={stage.video} poster={stage.poster} width={1200} height={864}
            aria-label={`${stage.label}: silent application walkthrough`} controls muted playsInline preload="none"
            onPointerDown={() => setRotation(false)} onPlay={() => setEnded(false)} onEnded={() => setEnded(true)} />
        </div>
        <div className="slide-copy">
          <p className="kicker">Step 0{index + 1} / 04</p>
          <h3>{stage.title}</h3>
          <p>{stage.description}</p>
          <a className="full-size" href={stage.video} target="_blank" rel="noreferrer">Open full-size video <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span></a>
        </div>
      </div>
      <div className="carousel-footer">
        <span className="kicker">HeartReadr desktop · Sample recording</span>
        <div className="arrows">
          <button type="button" className="icon-control" aria-label="Previous stage" onClick={() => choose(index - 1)}>←</button>
          <button type="button" className="icon-control" aria-label="Next stage" onClick={() => choose(index + 1)}>→</button>
        </div>
      </div>
    </div>
  );
}
