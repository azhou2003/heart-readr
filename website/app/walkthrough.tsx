"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const stages = [
  {
    label: "Open & select",
    image: "/previews/select.webp",
    alt: "The HeartReadr workspace with boxes drawn over Pulse and SpO₂ on the sample monitor.",
    title: "Open a video and select the displays.",
    description: "Scrub to a clear frame, then draw a box around each number you want HeartReadr to read. Name the regions so you can identify them in the CSV.",
  },
  {
    label: "Process",
    image: "/previews/process.webp",
    alt: "HeartReadr reading sampled frames, with a progress bar and estimated time remaining.",
    title: "Run OCR on the selected regions.",
    description: "Watch the progress as HeartReadr reads your video on your computer. Use Save and stop to write a checkpoint if you want to resume later.",
  },
  {
    label: "Review",
    image: "/previews/review.webp",
    alt: "The review screen showing a saved frame where the Pulse display is blank.",
    title: "Review the readings that need a second look.",
    description: "See the source frame for each flagged value. Confirm the reading, correct it, or mark it unreadable before exporting.",
  },
  {
    label: "Export CSV",
    image: "/previews/export.webp",
    alt: "HeartReadr offering Basic CSV and Detailed CSV after the flagged reading was resolved.",
    title: "Save your timestamped CSV.",
    description: "Choose a basic CSV for the readings, or a detailed CSV that adds OCR confidence and review status. Pick where to save it.",
  },
];

export default function Walkthrough() {
  const carousel = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [rotation, setRotation] = useState<boolean | null>(null);
  const [inView, setInView] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setRotation(!motion.matches);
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
    if (!rotation || !inView || hovering || !visible) return;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % stages.length), 7500);
    return () => window.clearTimeout(timer);
  }, [index, rotation, inView, hovering, visible]);

  function choose(next: number) {
    setRotation(false);
    setIndex((next + stages.length) % stages.length);
  }

  const stage = stages[index];
  const rotationLabel = rotation ? "Pause automatic rotation" : "Start automatic rotation";

  return (
    <div ref={carousel} className="carousel" role="region" aria-roledescription="carousel" aria-label="HeartReadr workflow"
      onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
      onFocusCapture={(event) => { if (!event.target.closest(".rotation")) setRotation(false); }}>
      <div className="carousel-controls">
        <button type="button" className="icon-control rotation" aria-label={rotationLabel} title={rotationLabel}
          onClick={() => setRotation(!rotation)}>{rotation ? "Ⅱ" : "▶"}</button>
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
          <Image key={stage.image} src={stage.image} width={1440} height={975}
            alt={stage.alt} sizes="(max-width: 760px) 90vw, 700px" />
        </div>
        <div className="slide-copy">
          <p className="kicker">Step 0{index + 1} / 04</p>
          <h3>{stage.title}</h3>
          <p>{stage.description}</p>
          <a className="full-size" href={stage.image} target="_blank" rel="noreferrer">View full-size capture <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span></a>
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
