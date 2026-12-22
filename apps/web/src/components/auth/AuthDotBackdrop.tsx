"use client";

import { useEffect, useRef } from "react";

const DOT_STEP = 14;
const BASE_DOT_RADIUS = 1.5;
const MAX_DOT_EXTRA_RADIUS = 0.9;
const INTERACT_RADIUS = 124;

const LIGHT_ACCENT_RGB = "169, 79, 48";
const DARK_ACCENT_RGB = "217, 119, 87";

/**
 * Decorative dot-pattern and terracotta glow backdrop for the authentication
 * brand panel. Preserves the static CSS dot pattern as the default/fallback
 * and layers a zero-re-render pointer-reactive dot + glow highlight on fine
 * pointers when `prefers-reduced-motion` is not enabled.
 */
export function AuthDotBackdrop() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const glow = glowRef.current;
    const panel = container?.parentElement;
    if (
      !container ||
      !canvas ||
      !glow ||
      !panel ||
      typeof window === "undefined"
    ) {
      return;
    }

    const reducedMotionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const finePointer =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    if (!finePointer) {
      return;
    }

    let isReducedMotion = reducedMotionQuery?.matches ?? false;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    let isDarkTheme = document.documentElement.classList.contains("dark");
    let width = panel.clientWidth || 640;
    let height = panel.clientHeight || 800;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cols = 0;
    let rows = 0;
    let energies = new Float32Array(0);
    const activeIndices = new Set<number>();
    let rafId = 0;
    let lastTime = 0;

    const rebuildGrid = () => {
      width = panel.clientWidth || width;
      height = panel.clientHeight || height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.max(1, Math.ceil(width / DOT_STEP) + 1);
      rows = Math.max(1, Math.ceil(height / DOT_STEP) + 1);
      energies = new Float32Array(cols * rows);
      activeIndices.clear();
      ctx.clearRect(0, 0, width, height);
    };

    const drawDot = (idx: number) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      // Align with CSS radial-gradient 14px tile center (7px, 7px)
      const cx = c * DOT_STEP + DOT_STEP / 2;
      const cy = r * DOT_STEP + DOT_STEP / 2;
      const clearRadius = BASE_DOT_RADIUS + MAX_DOT_EXTRA_RADIUS + 2;

      ctx.clearRect(
        cx - clearRadius,
        cy - clearRadius,
        clearRadius * 2,
        clearRadius * 2,
      );

      const energy = energies[idx];
      if (energy <= 0.004) {
        return;
      }

      const rgb = isDarkTheme ? DARK_ACCENT_RGB : LIGHT_ACCENT_RGB;
      const alpha = Math.min(isDarkTheme ? 0.72 : 0.68, energy * 0.72);
      const radius = BASE_DOT_RADIUS + energy * MAX_DOT_EXTRA_RADIUS;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.fill();
    };

    const tick = (now: number) => {
      rafId = 0;
      if (isReducedMotion || activeIndices.size === 0) {
        lastTime = 0;
        return;
      }

      const dt = lastTime === 0 ? 0.016 : Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const decay = Math.exp(-dt * 4.5);

      for (const idx of activeIndices) {
        const next = energies[idx] * decay;
        if (next <= 0.004) {
          energies[idx] = 0;
          activeIndices.delete(idx);
        } else {
          energies[idx] = next;
        }
        drawDot(idx);
      }

      if (activeIndices.size > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        lastTime = 0;
      }
    };

    const ensureAnimating = () => {
      if (!isReducedMotion && activeIndices.size > 0 && !rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (isReducedMotion) {
        return;
      }
      if (event.pointerType && event.pointerType !== "mouse" && event.pointerType !== "pen") {
        return;
      }
      const rect = panel.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;

      glow.style.setProperty("--pointer-x", `${px.toFixed(1)}px`);
      glow.style.setProperty("--pointer-y", `${py.toFixed(1)}px`);
      glow.style.opacity = "1";

      const half = DOT_STEP / 2;
      const minCol = Math.max(
        0,
        Math.floor((px - INTERACT_RADIUS - half) / DOT_STEP),
      );
      const maxCol = Math.min(
        cols - 1,
        Math.ceil((px + INTERACT_RADIUS - half) / DOT_STEP),
      );
      const minRow = Math.max(
        0,
        Math.floor((py - INTERACT_RADIUS - half) / DOT_STEP),
      );
      const maxRow = Math.min(
        rows - 1,
        Math.ceil((py + INTERACT_RADIUS - half) / DOT_STEP),
      );

      const radiusSq = INTERACT_RADIUS * INTERACT_RADIUS;
      for (let r = minRow; r <= maxRow; r++) {
        const cy = r * DOT_STEP + half;
        const dy = cy - py;
        for (let c = minCol; c <= maxCol; c++) {
          const cx = c * DOT_STEP + half;
          const dx = cx - px;
          const distSq = dx * dx + dy * dy;
          if (distSq >= radiusSq) {
            continue;
          }
          const norm = 1 - Math.sqrt(distSq) / INTERACT_RADIUS;
          const targetEnergy = Math.min(1, Math.pow(norm, 1.6));
          const idx = r * cols + c;
          if (targetEnergy > energies[idx]) {
            energies[idx] = targetEnergy;
            activeIndices.add(idx);
            drawDot(idx);
          }
        }
      }

      ensureAnimating();
    };

    const handlePointerLeave = () => {
      glow.style.opacity = "0";
      ensureAnimating();
    };

    rebuildGrid();

    const resizeObs =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(rebuildGrid)
        : null;
    resizeObs?.observe(panel);

    const themeObs =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            const nextDark = document.documentElement.classList.contains("dark");
            if (nextDark !== isDarkTheme) {
              isDarkTheme = nextDark;
              for (const idx of activeIndices) {
                drawDot(idx);
              }
            }
          })
        : null;
    themeObs?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      isReducedMotion = event.matches;
      if (isReducedMotion) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTime = 0;
        energies.fill(0);
        activeIndices.clear();
        ctx.clearRect(0, 0, width, height);
        glow.style.opacity = "0";
      }
    };

    reducedMotionQuery?.addEventListener?.("change", handleReducedMotionChange);
    panel.addEventListener("pointermove", handlePointerMove, { passive: true });
    panel.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    panel.addEventListener("pointercancel", handlePointerLeave, {
      passive: true,
    });

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      resizeObs?.disconnect();
      themeObs?.disconnect();
      reducedMotionQuery?.removeEventListener?.(
        "change",
        handleReducedMotionChange,
      );
      panel.removeEventListener("pointermove", handlePointerMove);
      panel.removeEventListener("pointerleave", handlePointerLeave);
      panel.removeEventListener("pointercancel", handlePointerLeave);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div
        data-testid="auth-dot-pattern"
        className="pointer-events-none absolute inset-0 opacity-[0.14] dark:opacity-[0.16]"
        style={{
          backgroundImage:
            "radial-gradient(circle, var(--shadowapi-text-muted) 1.5px, transparent 1.5px)",
          backgroundSize: "14px 14px",
        }}
      />
      <canvas
        ref={canvasRef}
        data-testid="auth-dot-canvas"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      <div className="landing-warm-glow pointer-events-none absolute inset-0" />
      <div
        ref={glowRef}
        data-testid="auth-pointer-glow"
        style={{ opacity: 0 }}
        className="landing-pointer-light pointer-events-none absolute inset-0"
      />
    </div>
  );
}
