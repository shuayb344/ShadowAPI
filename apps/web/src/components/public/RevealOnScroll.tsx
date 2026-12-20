"use client";

import { useRef, type ReactNode } from "react";

import { ensureGsapRegistered, gsap, useGSAP } from "./gsap-setup";

export interface RevealOnScrollProps {
  children: ReactNode;
  className?: string;
}

/**
 * ScrollTrigger-backed reveal wrapper for landing sections.
 * Respects `prefers-reduced-motion: reduce` and leaves content visible
 * without CSS/GSAP conflicts.
 */
export function RevealOnScroll({
  children,
  className = "",
}: RevealOnScrollProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useGSAP(
    () => {
      const node = ref.current;
      if (!node || typeof window === "undefined") {
        return;
      }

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

          const rect = node.getBoundingClientRect();
          if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
            return;
          }

          gsap.from(node, {
            y: 18,
            opacity: 0,
            duration: 0.6,
            ease: "power2.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: node,
              start: "top 88%",
              once: true,
            },
          });
        },
      );

      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
