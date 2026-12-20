"use client";

import { useEffect, useRef } from "react";

export interface InteractiveFlowBackdropProps {
  variant?: "hero" | "failure";
}

interface FailureLaneSpec {
  id: "latency" | "http_error" | "timeout" | "socket_reset";
  label: string;
  statusText: string;
  cycleSeconds: number;
  phaseOffset: number;
  staticProgress: number;
}

const GRID_STEP = 14;
const GRID_PIXEL_SIZE = 3;
const GRID_INTERACT_RADIUS = 132;

const LIGHT_GRID_BASE_RGB = "85, 101, 97";
const LIGHT_GRID_ACCENT_RGB = "169, 79, 48";
const DARK_GRID_BASE_RGB = "152, 166, 160";
const DARK_GRID_ACCENT_RGB = "217, 119, 87";

const FAILURE_LANES: readonly FailureLaneSpec[] = [
  {
    id: "latency",
    label: "LATENCY",
    statusText: "200 OK · 1,500ms",
    cycleSeconds: 5.4,
    phaseOffset: 0.0,
    staticProgress: 0.56,
  },
  {
    id: "http_error",
    label: "HTTP ERROR",
    statusText: "503 ERR",
    cycleSeconds: 3.6,
    phaseOffset: 0.28,
    staticProgress: 0.88,
  },
  {
    id: "timeout",
    label: "TIMEOUT",
    statusText: "504 · THRESHOLD",
    cycleSeconds: 6.2,
    phaseOffset: 0.52,
    staticProgress: 0.78,
  },
  {
    id: "socket_reset",
    label: "SOCKET DROP",
    statusText: "ECONNRESET",
    cycleSeconds: 3.2,
    phaseOffset: 0.74,
    staticProgress: 0.52,
  },
];

/** Deterministic pseudo-random helper so SSR/CSR cells stay consistent. */
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Ambient Canvas 2D backdrop:
 * - `hero`: Full-background interactive square pixel grid with radial accent
 *   illumination around the pointer and smooth fade-out when idle.
 * - `failure`: Minimal 4-lane API failure simulation laboratory visualizing
 *   latency holds, HTTP 503 errors, 504 timeouts, and dropped sockets.
 */
export function InteractiveFlowBackdrop({
  variant = "hero",
}: InteractiveFlowBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const targetSection = container?.parentElement;
    if (!container || !canvas || !targetSection || typeof window === "undefined") {
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let isDarkTheme = document.documentElement.classList.contains("dark");
    let width = targetSection.clientWidth || 1280;
    let height = targetSection.clientHeight || 560;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let rafId = 0;
    let lastTime = 0;
    let isInView = true;
    let isTabVisible =
      typeof document === "undefined"
        ? true
        : document.visibilityState !== "hidden";

    if (variant === "hero") {
      let cols = 0;
      let rows = 0;
      let offsetX = 0;
      let offsetY = 0;
      let energies = new Float32Array(0);
      let baseAlphas = new Float32Array(0);
      let organicWeights = new Float32Array(0);
      const activeIndices = new Set<number>();

      const buildGrid = () => {
        cols = Math.max(1, Math.floor(width / GRID_STEP));
        rows = Math.max(1, Math.floor(height / GRID_STEP));
        offsetX = Math.floor((width - (cols - 1) * GRID_STEP - GRID_PIXEL_SIZE) / 2);
        offsetY = Math.floor((height - (rows - 1) * GRID_STEP - GRID_PIXEL_SIZE) / 2);

        const total = cols * rows;
        energies = new Float32Array(total);
        baseAlphas = new Float32Array(total);
        organicWeights = new Float32Array(total);
        activeIndices.clear();

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const n1 = seededUnit(c * 31 + r * 17 + 7);
            const n2 = seededUnit(c * 13 + r * 43 + 19);
            baseAlphas[idx] = 0.08 + n1 * 0.07;
            organicWeights[idx] = 0.68 + n2 * 0.5;
          }
        }
      };

      const drawCell = (idx: number) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const x = offsetX + c * GRID_STEP;
        const y = offsetY + r * GRID_STEP;
        const energy = energies[idx];

        ctx.clearRect(x - 1, y - 1, GRID_PIXEL_SIZE + 2, GRID_PIXEL_SIZE + 2);

        const baseRgb = isDarkTheme ? DARK_GRID_BASE_RGB : LIGHT_GRID_BASE_RGB;
        const accentRgb = isDarkTheme
          ? DARK_GRID_ACCENT_RGB
          : LIGHT_GRID_ACCENT_RGB;

        if (energy <= 0.004) {
          const baseAlpha = baseAlphas[idx] * (isDarkTheme ? 1.1 : 1.0);
          ctx.fillStyle = `rgba(${baseRgb}, ${baseAlpha.toFixed(3)})`;
          ctx.fillRect(x, y, GRID_PIXEL_SIZE, GRID_PIXEL_SIZE);
          return;
        }

        const baseAlpha = baseAlphas[idx] * (1 - energy);
        if (baseAlpha > 0.01) {
          ctx.fillStyle = `rgba(${baseRgb}, ${baseAlpha.toFixed(3)})`;
          ctx.fillRect(x, y, GRID_PIXEL_SIZE, GRID_PIXEL_SIZE);
        }

        const accentAlpha = Math.min(isDarkTheme ? 0.78 : 0.85, energy * 0.85);
        ctx.fillStyle = `rgba(${accentRgb}, ${accentAlpha.toFixed(3)})`;
        ctx.fillRect(x, y, GRID_PIXEL_SIZE, GRID_PIXEL_SIZE);
      };

      const drawFullGrid = () => {
        ctx.clearRect(0, 0, width, height);
        const total = cols * rows;
        for (let i = 0; i < total; i++) {
          drawCell(i);
        }
      };

      const resizeCanvas = () => {
        width = targetSection.clientWidth || width;
        height = targetSection.clientHeight || height;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        buildGrid();
        drawFullGrid();
      };

      resizeCanvas();

      if (reducedMotion) {
        const handleReducedResize = () => resizeCanvas();
        const resizeObs =
          typeof ResizeObserver !== "undefined"
            ? new ResizeObserver(handleReducedResize)
            : null;
        resizeObs?.observe(targetSection);
        const themeObs =
          typeof MutationObserver !== "undefined"
            ? new MutationObserver(() => {
                const nextDark = document.documentElement.classList.contains("dark");
                if (nextDark !== isDarkTheme) {
                  isDarkTheme = nextDark;
                  drawFullGrid();
                }
              })
            : null;
        themeObs?.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
        window.addEventListener("resize", handleReducedResize, { passive: true });
        return () => {
          resizeObs?.disconnect();
          themeObs?.disconnect();
          window.removeEventListener("resize", handleReducedResize);
        };
      }

      const tick = (now: number) => {
        rafId = 0;
        if (!isInView || !isTabVisible || activeIndices.size === 0) {
          lastTime = 0;
          return;
        }

        const dt = lastTime === 0 ? 0.016 : Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        const decay = Math.exp(-dt * 4.2);

        for (const idx of activeIndices) {
          const next = energies[idx] * decay;
          if (next <= 0.004) {
            energies[idx] = 0;
            activeIndices.delete(idx);
          } else {
            energies[idx] = next;
          }
          drawCell(idx);
        }

        if (activeIndices.size > 0) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          lastTime = 0;
        }
      };

      const ensureAnimating = () => {
        if (isInView && isTabVisible && activeIndices.size > 0 && !rafId) {
          lastTime = 0;
          rafId = window.requestAnimationFrame(tick);
        }
      };

      const handlePointerMove = (event: PointerEvent) => {
        if (!finePointer) {
          return;
        }
        const rect = targetSection.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return;
        }
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;

        const minCol = Math.max(
          0,
          Math.floor((px - GRID_INTERACT_RADIUS - offsetX) / GRID_STEP),
        );
        const maxCol = Math.min(
          cols - 1,
          Math.ceil((px + GRID_INTERACT_RADIUS - offsetX) / GRID_STEP),
        );
        const minRow = Math.max(
          0,
          Math.floor((py - GRID_INTERACT_RADIUS - offsetY) / GRID_STEP),
        );
        const maxRow = Math.min(
          rows - 1,
          Math.ceil((py + GRID_INTERACT_RADIUS - offsetY) / GRID_STEP),
        );

        const radiusSq = GRID_INTERACT_RADIUS * GRID_INTERACT_RADIUS;
        for (let r = minRow; r <= maxRow; r++) {
          const cy = offsetY + r * GRID_STEP + GRID_PIXEL_SIZE / 2;
          const dy = cy - py;
          for (let c = minCol; c <= maxCol; c++) {
            const cx = offsetX + c * GRID_STEP + GRID_PIXEL_SIZE / 2;
            const dx = cx - px;
            const distSq = dx * dx + dy * dy;
            if (distSq >= radiusSq) {
              continue;
            }
            const norm = 1 - Math.sqrt(distSq) / GRID_INTERACT_RADIUS;
            const idx = r * cols + c;
            const targetEnergy = Math.min(
              1,
              Math.pow(norm, 1.75) * organicWeights[idx],
            );
            if (targetEnergy > energies[idx]) {
              energies[idx] = targetEnergy;
              activeIndices.add(idx);
              drawCell(idx);
            }
          }
        }

        ensureAnimating();
      };

      const handleVisibilityChange = () => {
        isTabVisible = document.visibilityState !== "hidden";
        if (!isTabVisible && rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        } else {
          ensureAnimating();
        }
      };

      let intersectionObserver: IntersectionObserver | null = null;
      if (typeof IntersectionObserver !== "undefined") {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            isInView = entries.some((entry) => entry.isIntersecting);
            if (!isInView && rafId) {
              window.cancelAnimationFrame(rafId);
              rafId = 0;
            } else {
              ensureAnimating();
            }
          },
          { threshold: 0.01 },
        );
        intersectionObserver.observe(targetSection);
      }

      const resizeObserver =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(() => {
              resizeCanvas();
            })
          : null;
      resizeObserver?.observe(targetSection);

      const themeObserver =
        typeof MutationObserver !== "undefined"
          ? new MutationObserver(() => {
              const nextDark = document.documentElement.classList.contains("dark");
              if (nextDark !== isDarkTheme) {
                isDarkTheme = nextDark;
                drawFullGrid();
              }
            })
          : null;
      themeObserver?.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });

      if (finePointer) {
        targetSection.addEventListener("pointermove", handlePointerMove, {
          passive: true,
        });
      }
      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("resize", resizeCanvas, { passive: true });

      return () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
        intersectionObserver?.disconnect();
        resizeObserver?.disconnect();
        themeObserver?.disconnect();
        if (finePointer) {
          targetSection.removeEventListener("pointermove", handlePointerMove);
        }
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("resize", resizeCanvas);
      };
    }

    // Variant: "failure" — Minimal 4-lane API failure simulation laboratory
    let elapsedSeconds = 0;

    const resizeFailureCanvas = () => {
      width = targetSection.clientWidth || width;
      height = targetSection.clientHeight || height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeFailureCanvas();

    const drawFailureLab = () => {
      ctx.clearRect(0, 0, width, height);

      // Position the 4 telemetry lanes in the upper-right negative space on
      // desktop so they sit cleanly beside the left-aligned heading, and span
      // subtly across the top on narrow mobile viewports.
      const isCompact = width < 768;
      const laneWidth = isCompact
        ? Math.min(190, width - 32)
        : Math.min(340, Math.max(220, width * 0.28));
      const laneStartX = isCompact
        ? Math.round(width - laneWidth - 16)
        : Math.round(width - laneWidth - Math.max(32, width * 0.05));
      const topY = isCompact ? 18 : 88;
      const laneGap = isCompact ? 13 : 36;

      const trackColor = isDarkTheme
        ? "rgba(245, 241, 236, 0.1)"
        : "rgba(16, 24, 23, 0.1)";
      const labelColor = isDarkTheme
        ? "rgba(152, 166, 160, 0.42)"
        : "rgba(85, 101, 97, 0.45)";
      const warnColor = isDarkTheme ? "#FBBF24" : "#9A5B00";
      const errColor = isDarkTheme ? "#F87171" : "#B91C1C";
      const okColor = isDarkTheme ? "#55B89A" : "#047857";

      for (let i = 0; i < FAILURE_LANES.length; i++) {
        const lane = FAILURE_LANES[i];
        const y = topY + i * laneGap;
        const p = reducedMotion
          ? lane.staticProgress
          : (elapsedSeconds / lane.cycleSeconds + lane.phaseOffset) % 1;

        ctx.save();
        // Subtle lane label & status tag (skip labels on ultra-compact 13px mobile spacing)
        if (!isCompact && typeof ctx.fillText === "function") {
          ctx.font = "500 9px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillStyle = labelColor;
          ctx.fillText(lane.label, laneStartX, y - 7);
        }

        // Short local timing baseline + start/end ticks (no full-section lines)
        ctx.strokeStyle = trackColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(laneStartX, y);
        ctx.lineTo(laneStartX + laneWidth, y);
        ctx.moveTo(laneStartX, y - 3);
        ctx.lineTo(laneStartX, y + 3);
        ctx.moveTo(laneStartX + laneWidth, y - 3);
        ctx.lineTo(laneStartX + laneWidth, y + 3);
        ctx.stroke();

        let signalX = laneStartX;
        let signalAlpha = 1;
        let signalColor = warnColor;
        let statusAlpha = 0.45;
        let statusColor = labelColor;

        if (lane.id === "latency") {
          // Deliberate mid-track hold before completing to 200 OK
          let progress = p;
          if (p < 0.3) {
            progress = (p / 0.3) * 0.48;
          } else if (p < 0.72) {
            progress = 0.48 + ((p - 0.3) / 0.42) * 0.08;
          } else {
            progress = 0.56 + ((p - 0.72) / 0.28) * 0.44;
          }
          signalX = laneStartX + laneWidth * progress;
          const isHolding = p >= 0.3 && p < 0.72;
          const arrived = p >= 0.9;
          signalColor = arrived ? okColor : warnColor;
          signalAlpha = isHolding ? 0.65 : 0.85;
          statusColor = arrived ? okColor : warnColor;
          statusAlpha = isHolding || arrived ? 0.65 : 0.35;

          // Subtle elapsed progress bar
          ctx.fillStyle = warnColor;
          ctx.globalAlpha = isDarkTheme ? 0.22 : 0.2;
          ctx.fillRect(laneStartX, y - 1, Math.max(2, signalX - laneStartX), 2);
        } else if (lane.id === "http_error") {
          // Travels to response boundary and triggers restrained 503 emphasis
          const travel = Math.min(1, p / 0.7);
          signalX = laneStartX + laneWidth * travel;
          const atError = p >= 0.7;
          signalColor = errColor;
          signalAlpha = atError ? 0.9 - ((p - 0.7) / 0.3) * 0.6 : 0.8;
          statusColor = errColor;
          statusAlpha = atError ? 0.75 : 0.35;

          if (atError) {
            ctx.strokeStyle = errColor;
            ctx.globalAlpha = (1 - (p - 0.7) / 0.3) * 0.45;
            ctx.strokeRect(laneStartX + laneWidth - 4, y - 5, 8, 10);
          }
        } else if (lane.id === "timeout") {
          // Advances to threshold marker at 78% and stalls without completing
          const thresholdX = laneStartX + laneWidth * 0.78;
          ctx.strokeStyle = warnColor;
          ctx.globalAlpha = 0.42;
          ctx.beginPath();
          ctx.moveTo(thresholdX, y - 5);
          ctx.lineTo(thresholdX, y + 5);
          ctx.stroke();

          const travel = Math.min(0.78, p * 1.15);
          signalX = laneStartX + laneWidth * travel;
          const stalled = travel >= 0.77;
          signalColor = warnColor;
          signalAlpha = stalled ? 0.5 : 0.82;
          statusColor = warnColor;
          statusAlpha = stalled ? 0.68 : 0.35;
        } else {
          // Dropped socket: moves partway, then terminates abruptly at 52%
          const dropX = laneStartX + laneWidth * 0.52;
          const active = p < 0.52;
          signalX = laneStartX + laneWidth * Math.min(0.52, p);
          signalColor = errColor;
          signalAlpha = active ? 0.82 : 0;
          statusColor = errColor;
          statusAlpha = !active && p < 0.88 ? 0.7 : 0.32;

          // Subtle severed-socket marker at 52%
          ctx.strokeStyle = errColor;
          ctx.globalAlpha = active ? 0.25 : 0.58;
          ctx.beginPath();
          ctx.moveTo(dropX - 3, y - 3);
          ctx.lineTo(dropX + 3, y + 3);
          ctx.moveTo(dropX + 3, y - 3);
          ctx.lineTo(dropX - 3, y + 3);
          ctx.stroke();
        }

        if (signalAlpha > 0.02) {
          ctx.globalAlpha = signalAlpha * (isDarkTheme ? 0.85 : 0.9);
          ctx.fillStyle = signalColor;
          ctx.fillRect(Math.round(signalX - 2.5), Math.round(y - 2.5), 5, 5);
        }

        if (!isCompact && typeof ctx.fillText === "function") {
          ctx.font = "500 9px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.globalAlpha = statusAlpha;
          ctx.fillStyle = statusColor;
          const textWidth = lane.statusText.length * 5.4;
          ctx.fillText(
            lane.statusText,
            Math.round(laneStartX + laneWidth - textWidth),
            y - 7,
          );
        }
        ctx.restore();
      }
    };

    if (reducedMotion) {
      drawFailureLab();
      const handleReducedResize = () => {
        resizeFailureCanvas();
        drawFailureLab();
      };
      const resizeObs =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(handleReducedResize)
          : null;
      resizeObs?.observe(targetSection);
      const themeObs =
        typeof MutationObserver !== "undefined"
          ? new MutationObserver(() => {
              const nextDark = document.documentElement.classList.contains("dark");
              if (nextDark !== isDarkTheme) {
                isDarkTheme = nextDark;
                drawFailureLab();
              }
            })
          : null;
      themeObs?.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
      window.addEventListener("resize", handleReducedResize, { passive: true });
      return () => {
        resizeObs?.disconnect();
        themeObs?.disconnect();
        window.removeEventListener("resize", handleReducedResize);
      };
    }

    const tickFailure = (now: number) => {
      rafId = 0;
      if (!isInView || !isTabVisible) {
        return;
      }
      const dt = lastTime === 0 ? 0.016 : Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsedSeconds += dt;
      drawFailureLab();
      rafId = window.requestAnimationFrame(tickFailure);
    };

    const syncFailureLoop = () => {
      if (isInView && isTabVisible) {
        if (!rafId) {
          lastTime = 0;
          rafId = window.requestAnimationFrame(tickFailure);
        }
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleFailureVisibility = () => {
      isTabVisible = document.visibilityState !== "hidden";
      syncFailureLoop();
    };

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          isInView = entries.some((entry) => entry.isIntersecting);
          syncFailureLoop();
        },
        { threshold: 0.01 },
      );
      intersectionObserver.observe(targetSection);
    }

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            resizeFailureCanvas();
          })
        : null;
    resizeObserver?.observe(targetSection);

    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            const nextDark = document.documentElement.classList.contains("dark");
            if (nextDark !== isDarkTheme) {
              isDarkTheme = nextDark;
              drawFailureLab();
            }
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    document.addEventListener("visibilitychange", handleFailureVisibility);
    window.addEventListener("resize", resizeFailureCanvas, { passive: true });

    syncFailureLoop();

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      intersectionObserver?.disconnect();
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener("visibilitychange", handleFailureVisibility);
      window.removeEventListener("resize", resizeFailureCanvas);
    };
  }, [variant]);

  return (
    <div
      ref={containerRef}
      data-testid={`flow-backdrop-${variant}`}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="relative h-full w-full" />
    </div>
  );
}
