/**
 * Next.js 16 instrumentation hook.
 *
 * In the Node.js runtime, `register()` validates configuration before request
 * handling. If validation fails, affected requests return HTTP 500. Next.js is
 * not guaranteed to exit the process or keep the listener closed.
 *
 * Validation is skipped during the production build because build-time and
 * runtime environments can differ; the same check runs again at runtime.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }

  const { validateWebEnv } = await import("./lib/env");
  validateWebEnv(process.env);
}
