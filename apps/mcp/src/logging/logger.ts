import { LOG_LEVEL_VALUES, type LogLevel } from "../config.js";
import { isSensitiveKey, REDACTED_VALUE, sanitizeValue } from "./redaction.js";

export const MCP_LOG_SERVICE_NAME = "shadowapi-mcp";
export const DEFAULT_LOG_LEVEL: LogLevel = "info";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const RESERVED_FIELD_NAMES = new Set(["time", "level", "service", "event"]);
const EVENT_NAME_PATTERN = /[^A-Za-z0-9_.:-]/g;
const MAX_EVENT_NAME_LENGTH = 96;

export type LogFields = Record<string, unknown>;

export interface LoggerOptions {
  level?: LogLevel;
  now?: () => Date;
  writeStdout?: (line: string) => void;
  writeStderr?: (line: string) => void;
}

export interface Logger {
  readonly level: LogLevel;
  isLevelEnabled: (level: LogLevel) => boolean;
  log: (level: LogLevel, event: string, fields?: LogFields) => void;
  debug: (event: string, fields?: LogFields) => void;
  info: (event: string, fields?: LogFields) => void;
  warn: (event: string, fields?: LogFields) => void;
  error: (event: string, fields?: LogFields) => void;
}

export function isLogLevel(value: unknown): value is LogLevel {
  return (
    typeof value === "string" &&
    (LOG_LEVEL_VALUES as readonly string[]).includes(value)
  );
}

function normalizeEventName(event: string): string {
  const cleaned = String(event)
    .replace(EVENT_NAME_PATTERN, "")
    .slice(0, MAX_EVENT_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : "log_event";
}

function appendFields(
  record: Record<string, unknown>,
  fields: LogFields | undefined,
): void {
  if (fields === undefined) {
    return;
  }

  const sanitized = sanitizeValue(fields);
  if (
    sanitized === null ||
    typeof sanitized !== "object" ||
    Array.isArray(sanitized)
  ) {
    return;
  }

  const entries = Object.entries(sanitized as Record<string, unknown>);
  for (const [key, value] of entries) {
    if (key === "requestId" && typeof value === "string") {
      record.requestId = value;
    }
  }

  for (const [key, value] of entries) {
    if (key === "requestId" || RESERVED_FIELD_NAMES.has(key)) {
      continue;
    }
    if (isSensitiveKey(key)) {
      record[key] = REDACTED_VALUE;
      continue;
    }
    record[key] = value;
  }
}

/**
 * Creates a structured JSON logger that never throws on write or serialization
 * failures so logging cannot interrupt request processing.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? DEFAULT_LOG_LEVEL;
  if (!isLogLevel(level)) {
    throw new Error("LOG_LEVEL must be one of: debug, info, warn, error");
  }

  const now = options.now ?? (() => new Date());
  const writeStdout = options.writeStdout ?? ((line: string) => console.log(line));
  const writeStderr =
    options.writeStderr ?? ((line: string) => console.error(line));
  const minimumRank = LEVEL_RANK[level];

  function write(
    recordLevel: LogLevel,
    event: string,
    fields?: LogFields,
  ): void {
    if (LEVEL_RANK[recordLevel] < minimumRank) {
      return;
    }

    try {
      const record: Record<string, unknown> = {
        time: now().toISOString(),
        level: recordLevel,
        service: MCP_LOG_SERVICE_NAME,
        event: normalizeEventName(event),
      };

      appendFields(record, fields);
      const line = JSON.stringify(record);

      if (recordLevel === "error") {
        writeStderr(line);
        return;
      }
      writeStdout(line);
    } catch {
      // Logging failures must never interrupt request processing.
    }
  }

  return {
    level,
    isLevelEnabled: (candidate: LogLevel) =>
      LEVEL_RANK[candidate] >= minimumRank,
    log: write,
    debug: (event, fields) => write("debug", event, fields),
    info: (event, fields) => write("info", event, fields),
    warn: (event, fields) => write("warn", event, fields),
    error: (event, fields) => write("error", event, fields),
  };
}
