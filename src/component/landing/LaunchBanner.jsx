"use client";
import { useReducedMotion } from "framer-motion";
import React from "react";

const PARTS = ["GO LIVE JANUARY 4", "MEGA LAUNCH MAY 2027", "INVITE ONLY"];
const SEPARATOR = "  ·  ";
const MESSAGE = PARTS.join(SEPARATOR);
const SEGMENT = `${MESSAGE}${SEPARATOR}`;

/**
 * Thin marquee strip at the bottom of the hero, beneath the CTA row,
 * announcing the beta launch date, the May mega launch, and the invite-only
 * framing.
 *
 * Its own `.animate-launch-marquee` utility (globals.css) reuses the site's
 * existing `scroll` keyframe at a much slower duration — the shared
 * `.animate-scroll` class stays untouched at its original pace for whatever
 * else might use it later; this strip just needed to be legible.
 *
 * Reduced motion: render the line once, statically, instead of hiding it —
 * same convention as every primitive in motion/kit.jsx.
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
        </p>
      </div>
    );
  }

  return (
    <div
      className="w-full overflow-hidden border-y border-white/8 bg-primary/10 py-2.5"
      role="note"
      aria-label={`Outmail: ${MESSAGE}.`}
    >
      <div className="flex w-max animate-launch-marquee whitespace-nowrap" aria-hidden="true">
        <span className="font-syne text-[11px] font-semibold uppercase tracking-[2.5px] text-accent-light">
          {SEGMENT.repeat(5)}
        </span>
        <span className="font-syne text-[11px] font-semibold uppercase tracking-[2.5px] text-accent-light">
          {SEGMENT.repeat(5)}
        </span>
      </div>
    </div>
  );
}
