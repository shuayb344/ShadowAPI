"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { Draggable } from "gsap/Draggable";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let registered = false;

/**
 * Registers GSAP plugins once on the client. Safe to call repeatedly.
 */
export function ensureGsapRegistered(): void {
  if (typeof window === "undefined" || registered) {
    return;
  }
  gsap.registerPlugin(useGSAP, ScrollTrigger, Draggable);
  registered = true;
}

export function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export { Draggable, gsap, ScrollTrigger, useGSAP };
