"use client";

import { useRef, type KeyboardEvent } from "react";

import {
  Draggable,
  ensureGsapRegistered,
  gsap,
  prefersReducedMotion,
  useGSAP,
} from "./gsap-setup";

const WORDMARK_LETTERS = [
  { char: "S", accent: false },
  { char: "h", accent: false },
  { char: "a", accent: false },
  { char: "d", accent: false },
  { char: "o", accent: false },
  { char: "w", accent: false },
  { char: "A", accent: true },
  { char: "P", accent: true },
  { char: "I", accent: true },
] as const;

/**
 * Typographic ShadowAPI wordmark with individually draggable letters powered by
 * GSAP Draggable. Constrains movement to the interaction arena, springs back on
 * release, supports keyboard nudging/bouncing, and respects prefers-reduced-motion.
 */
export function InteractiveWordmark() {
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const letterRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const { contextSafe } = useGSAP(
    () => {
      if (typeof window === "undefined") {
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
          if (context.conditions?.reduceMotion || !arenaRef.current) {
            return;
          }

          const letters = letterRefs.current.filter(
            (el): el is HTMLSpanElement => el !== null,
          );
          if (letters.length === 0) {
            return;
          }

          const draggables = Draggable.create(letters, {
            type: "x,y",
            bounds: arenaRef.current,
            edgeResistance: 0.65,
            cursor: "grab",
            activeCursor: "grabbing",
            zIndexBoost: true,
            onDrag() {
              const tilt = gsap.utils.clamp(-8, 8, this.deltaX * 0.45);
              gsap.to(this.target, {
                rotation: tilt,
                duration: 0.15,
                ease: "power2.out",
                overwrite: "auto",
              });
            },
            onDragEnd() {
              gsap.to(this.target, {
                x: 0,
                y: 0,
                rotation: 0,
                duration: 0.78,
                ease: "elastic.out(1, 0.45)",
                overwrite: "auto",
              });
            },
          });

          return () => {
            for (const instance of draggables) {
              instance.kill();
            }
          };
        },
      );

      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  const handleLetterKeyDown = contextSafe(
    (index: number, event: KeyboardEvent<HTMLSpanElement>) => {
      const target = letterRefs.current[index];
      if (!target || prefersReducedMotion()) {
        return;
      }

      let dx = 0;
      let dy = 0;

      if (event.key === "ArrowLeft") dx = -18;
      else if (event.key === "ArrowRight") dx = 18;
      else if (event.key === "ArrowUp") dy = -18;
      else if (event.key === "ArrowDown") dy = 18;
      else if (event.key === "Enter" || event.key === " ") dy = -22;
      else return;

      event.preventDefault();
      gsap.fromTo(
        target,
        { x: dx, y: dy, rotation: dx * 0.25 },
        {
          x: 0,
          y: 0,
          rotation: 0,
          duration: 0.75,
          ease: "elastic.out(1, 0.45)",
          overwrite: "auto",
        },
      );
    },
  );

  return (
    <div
      ref={sectionRef}
      role="region"
      aria-label="Interactive ShadowAPI wordmark"
      className="mt-8 pt-6 pb-2 sm:mt-10 sm:pt-8 sm:pb-4"
    >
      <div
        ref={arenaRef}
        className="relative flex flex-col items-center justify-center overflow-hidden py-4 sm:py-6"
      >
        <p className="mb-4 text-xs font-medium tracking-wide text-muted-foreground">
          Hover and drag the letters
        </p>

        <div
          role="group"
          aria-label="ShadowAPI interactive lettering"
          className="flex flex-wrap items-baseline justify-center select-none"
        >
          {WORDMARK_LETTERS.map((item, idx) => (
            <span
              key={`${item.char}-${idx}`}
              ref={(el) => {
                letterRefs.current[idx] = el;
              }}
              role="button"
              tabIndex={0}
              aria-label={`ShadowAPI letter ${item.char} — drag or press arrow keys`}
              onKeyDown={(e) => handleLetterKeyDown(idx, e)}
              data-wordmark-letter={item.char}
              className={`inline-block cursor-grab px-[0.01em] font-display text-[clamp(3.25rem,11.5vw,8.75rem)] leading-none font-semibold tracking-[-0.04em] transition-colors duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus active:cursor-grabbing ${
                item.accent ? "text-accent" : "text-foreground"
              }`}
            >
              {item.char}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
