"use client";

import { useEffect, useRef, useState } from "react";

const stages = [
  {
    label: "Open & select",
    video: "/previews/select.mp4",
    poster: "/previews/select.webp",
    description: "Open a video and scrub to a clear frame. Draw and name a region around each display you want to read.",
  },
  {
    label: "Process",
    video: "/previews/process.mp4",
    poster: "/previews/process.webp",
    description: "Choose a sampling rate and run OCR. Use Save and stop to pick up from a checkpoint later.",
  },
  {
    label: "Review",
    video: "/previews/review.mp4",
    poster: "/previews/review.webp",
    description: "Check the saved frame for each flag. Confirm or correct the reading, or mark it unreadable.",
  },
  {
    label: "Export CSV",
    video: "/previews/export.mp4",
    poster: "/previews/export.webp",
    description: "Save a basic CSV of your readings, or a detailed CSV with confidence scores and review status.",
  },
];

export default function Walkthrough() {
  const video = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (!motion.matches && !document.hidden) {
        void player.play().catch(() => {
          // The native controls remain available when autoplay is blocked.
        });
      }
    }, { threshold: 0.3 });
    observer.observe(player);
    return () => observer.disconnect();
  }, [index]);

  function moveStage(direction: number) {
    setIndex((current) => (current + direction + stages.length) % stages.length);
  }

  const stage = stages[index];

  return (
    <div className="wrap carousel" role="region" aria-roledescription="carousel" aria-labelledby="walkthrough-title">
      <header className="slide-heading">
        <h2 id="walkthrough-title" className="kicker">Walkthrough</h2>
        <div className="slide-title" aria-live="polite" aria-atomic="true">
          <h3>{stage.label}</h3>
          <p className="kicker">Step {index + 1} / {stages.length}</p>
        </div>
      </header>
      <button type="button" className="carousel-arrow previous" aria-label="Previous stage" onClick={() => moveStage(-1)}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <div className="slide-art">
        <video key={stage.video} ref={video} src={stage.video} poster={stage.poster} width={1200} height={864}
          aria-label={`${stage.label}: silent application walkthrough`} controls controlsList="nofullscreen" muted playsInline preload="none" />
      </div>
      <button type="button" className="carousel-arrow next" aria-label="Next stage" onClick={() => moveStage(1)}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
      <p className="slide-copy">{stage.description}</p>
    </div>
  );
}
