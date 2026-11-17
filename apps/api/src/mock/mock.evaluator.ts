import {
  isPlainObject,
  type ConditionOperator,
  type ConditionSource,
  type JsonPrimitive,
} from "../scenarios/scenarios.schema.js";

const DANGEROUS_PROPERTIES = new Set(["__proto__", "prototype", "constructor"]);

/**
 * Normalized incoming request snapshot evaluated against scenario conditions.
 */
export interface MockRequestData {
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body: unknown;
}

/**
 * Representation of a single scenario condition stored in PostgreSQL.
 */
export interface ScenarioConditionRecord {
  id: string;
  scenarioId: string;
  source: ConditionSource;
  property: string;
  operator: ConditionOperator;
  value: unknown;
}

/**
 * Evaluatable scenario with priority, creation timestamp, and conditions.
 */
export interface EvaluatableScenario {
  id: string;
  name: string;
  priority: number;
  createdAt: Date;
  conditions: ScenarioConditionRecord[];
}

/**
 * Property resolution outcome, strictly distinguishing missing properties
 * from properties present with an explicit null value.
 */
export type PropertyResolution =
  | { present: true; value: unknown }
  | { present: false };

/**
 * Determines whether a value is a valid JSON primitive.
 * Objects, arrays, functions, symbols, and undefined are not primitives.
 */
function isPrimitive(val: unknown): val is JsonPrimitive {
  return (
    val === null ||
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean"
  );
}

/**
 * Resolves a property from the incoming request based on the condition source.
 *
 * Rules:
 * - `header`: property name is normalized to lowercase (case-insensitive); values are strings.
 * - `query`: property name is case-sensitive; values are strings or string arrays.
 * - `body`: supports dot notation with safe own-property traversal; blocks dangerous keys.
 * - `path_param`: deferred; always returns `{ present: false }`.
 */
export function resolveRequestProperty(
  req: MockRequestData,
  source: ConditionSource,
  property: string,
): PropertyResolution {
  switch (source) {
    case "path_param": {
      // Path parameters are deferred (exact path matching only); never resolves.
      return { present: false };
    }

    case "header": {
      const normalizedProp = property.toLowerCase();
      if (DANGEROUS_PROPERTIES.has(normalizedProp)) {
        return { present: false };
      }

      if (!req.headers || !Object.prototype.hasOwnProperty.call(req.headers, normalizedProp)) {
        return { present: false };
      }

      const val = req.headers[normalizedProp];
      if (val === undefined) {
        return { present: false };
      }

      return { present: true, value: val };
    }

    case "query": {
      if (DANGEROUS_PROPERTIES.has(property)) {
        return { present: false };
      }

      if (!req.query || !Object.prototype.hasOwnProperty.call(req.query, property)) {
        return { present: false };
      }

      const val = req.query[property];
      if (val === undefined) {
        return { present: false };
      }

      return { present: true, value: val };
    }

    case "body": {
      if (req.body === null || req.body === undefined || typeof req.body !== "object") {
        return { present: false };
      }

      const segments = property.split(".");
      if (segments.length === 0) {
        return { present: false };
      }

      let current: unknown = req.body;
      for (const segment of segments) {
        if (DANGEROUS_PROPERTIES.has(segment)) {
          return { present: false };
        }

        if (current === null || current === undefined || typeof current !== "object") {
          return { present: false };
        }

        if (!Object.prototype.hasOwnProperty.call(current, segment)) {
          return { present: false };
        }

        current = (current as Record<string, unknown>)[segment];
      }

      return { present: true, value: current };
    }

    default: {
      return { present: false };
    }
  }
}

/**
 * Evaluates a single scenario condition against the request data.
 *
 * Rules:
 * - `path_param` conditions always evaluate to `false` (including for `not_exists`).
 * - `exists`: returns true if property is present (including explicit null).
 * - `not_exists`: returns true if property is absent.
 * - Missing properties match neither `equals` nor `not_equals` (returns false).
 * - Equality supports primitive values only; objects and arrays do not match.
 * - Repeated query parameters (arrays): `equals` matches if any item matches;
 *   `not_equals` matches if all items differ (provided property exists).
 */
export function evaluateCondition(
  condition: ScenarioConditionRecord,
  req: MockRequestData,
): boolean {
  // Correction 1: path_param is deferred. Every condition using this source must return false,
  // including not_exists.
  if (condition.source === "path_param") {
    return false;
  }

  const resolution = resolveRequestProperty(req, condition.source, condition.property);

  if (condition.operator === "exists") {
    return resolution.present;
  }

  if (condition.operator === "not_exists") {
    return !resolution.present;
  }

  // Missing properties match neither `equals` nor `not_equals`
  if (!resolution.present) {
    return false;
  }

  const target = resolution.value;

  // Repeated query parameters represented as arrays
  if (Array.isArray(target)) {
    if (!isPrimitive(condition.value)) {
      return false;
    }

    if (condition.operator === "equals") {
      return target.some((item) => isPrimitive(item) && item === condition.value);
    }

    if (condition.operator === "not_equals") {
      return target.every((item) => isPrimitive(item) && item !== condition.value);
    }

    return false;
  }

  // Primitive value restriction for equals and not_equals
  if (!isPrimitive(target) || !isPrimitive(condition.value)) {
    return false;
  }

  if (condition.operator === "equals") {
    return target === condition.value;
  }

  if (condition.operator === "not_equals") {
    return target !== condition.value;
  }

  return false;
}

/**
 * Evaluates all conditions of a scenario using strict AND logic.
 * Returns true if every condition matches; false if conditions array is empty or any condition fails.
 */
export function evaluateScenario(
  scenario: EvaluatableScenario,
  req: MockRequestData,
): boolean {
  if (!scenario.conditions || scenario.conditions.length === 0) {
    return false;
  }

  for (const condition of scenario.conditions) {
    if (!evaluateCondition(condition, req)) {
      return false;
    }
  }

  return true;
}

/**
 * Selects the winning scenario among candidates using deterministic priority ordering.
 *
 * Rules:
 * - Does not mutate the input array (creates a sorted shallow copy).
 * - Sort order:
 *   1. priority DESC (higher priority wins)
 *   2. createdAt ASC (older scenario wins)
 *   3. id ASC (lexicographical UUID tie-breaker)
 * - Returns the first matching scenario, or null if no conditional scenario matches.
 */
export function selectMatchingScenario<T extends EvaluatableScenario>(
  scenarios: readonly T[],
  req: MockRequestData,
): T | null {
  if (scenarios.length === 0) {
    return null;
  }

  // Correction 2: selectMatchingScenario must not mutate its input array. Sort a copied array.
  const sorted = [...scenarios].sort((a, b) => {
    // 1. priority DESC
    if (a.priority !== b.priority) {
      return b.priority - a.priority;
    }

    // 2. createdAt ASC
    const aTime = a.createdAt.getTime();
    const bTime = b.createdAt.getTime();
    if (aTime !== bTime) {
      return aTime - bTime;
    }

    // 3. id ASC
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

  for (const scenario of sorted) {
    if (evaluateScenario(scenario, req)) {
      return scenario;
    }
  }

  return null;
}
