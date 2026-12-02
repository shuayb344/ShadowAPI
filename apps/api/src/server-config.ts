const DEFAULT_PORT = 3001;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const PORT_DIGITS_REGEX = /^\d+$/;
const PORT_ERROR_MESSAGE = "PORT must be an integer between 1 and 65535";

/**
 * Reads and validates the `PORT` environment variable.
 *
 * Defaults to `3001` when `PORT` is omitted (`undefined`). Rejects blank,
 * non-numeric, negative, decimal, hexadecimal, scientific-notation, zero, and
 * out-of-range values before the database pool or HTTP server is initialized.
 */
export function getPort(env: NodeJS.ProcessEnv = process.env): number {
  const rawPort = env.PORT;
  if (rawPort === undefined) {
    return DEFAULT_PORT;
  }

  const trimmed = rawPort.trim();
  if (!PORT_DIGITS_REGEX.test(trimmed)) {
    throw new Error(PORT_ERROR_MESSAGE);
  }

  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new Error(PORT_ERROR_MESSAGE);
  }

  return port;
}
