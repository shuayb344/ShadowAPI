"use client";

import { useRef, type ReactNode } from "react";

import { ensureGsapRegistered, gsap, useGSAP } from "./gsap-setup";

export interface HeroEntranceProps {
  children: ReactNode;
  className?: string;
}

/**
 * Coordinates the hero entrance sequence using GSAP + matchMedia.
 * Targets `[data-hero-stagger]` elements in order and respects
 * `prefers-reduced-motion: reduce` by leaving elements immediately visible.
 */
export function HeroEntrance({ children, className = "" }: HeroEntranceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useGSAP(
    () => {
      ensureGsapRegistered();
      const mm = gsap.matchMedia();

      mm.add(
        {
          reduceMotion: "(prefers-reduced-motion: reduce)",
          motionOk: "(prefers-reduced-motion: no-preference)",
        },
        (context) => {
          if (context.conditions?.reduceMotion) {
            return;
          }

          const targets = gsap.utils.toArray<HTMLElement>(
            "[data-hero-stagger]",
            containerRef.current,
          );
          if (targets.length === 0) {
            return;
          }

          gsap.from(targets, {
            y: 18,
            opacity: 0,
            duration: 0.65,
            stagger: 0.08,
            ease: "power3.out",
            clearProps: "transform,opacity",
          });
        },
      );

      return () => mm.revert();
    },
    { scope: containerRef },
  );

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}
