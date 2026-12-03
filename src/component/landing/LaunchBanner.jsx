"use client";
import { useReducedMotion } from "framer-motion";
import React from "react";

const MESSAGE = "GOING LIVE JANUARY 4TH";
const SUB = "INVITE ONLY FOR THE FIRST 1,000";
const SEPARATOR = "  ·  ";
const SEGMENT = `${MESSAGE}${SEPARATOR}${SUB}${SEPARATOR}`;

/**
 * Thin marquee strip across the top of the hero, announcing the launch date
 * and the invite-only cap.
 *
 * Reuses the site's existing `.animate-scroll` keyframe (globals.css) rather
 * than adding a new one — it already does exactly this: translateX 0% to
 * -50%, seamless as long as the animated row is the content repeated twice.
 *
 * Reduced motion: render the two lines once, statically, instead of hiding
 * them — same convention as every primitive in motion/kit.jsx.
 */
export default function LaunchBanner() {
  const reduce = useReducedMotion();

  if (reduce) {
    return (
      <div
        className="w-full border-y border-white/8 bg-primary/10 px-6 py-2.5 text-center"
        role="note"
      >
        <p className="font-syne text-[11px] font-semibold uppercase tracking-[2.5px] text-accent-light">
          {MESSAGE}
          {SEPARATOR}
          {SUB}
        </p>
      </div>
    );
  }

  return (
    <div
      className="w-full overflow-hidden border-y border-white/8 bg-primary/10 py-2.5"
      role="note"
      aria-label={`Outmail: ${MESSAGE}. ${SUB}.`}
    >
      <div className="flex w-max animate-scroll whitespace-nowrap" aria-hidden="true">
        <span className="font-syne text-[11px] font-semibold uppercase tracking-[2.5px] text-accent-light">
          {SEGMENT.repeat(6)}
        </span>
        <span className="font-syne text-[11px] font-semibold uppercase tracking-[2.5px] text-accent-light">
          {SEGMENT.repeat(6)}
        </span>
      </div>
    </div>
  );
}
