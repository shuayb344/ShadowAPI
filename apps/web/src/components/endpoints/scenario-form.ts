import type {
  ConditionOperator,
  ConditionSource,
  CreateScenarioConditionInput,
  CreateScenarioInput,
  ScenarioCondition,
  ScenarioFailureType,
  UpdateScenarioInput,
} from "../../lib/api";

export const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;
export const MAX_RESPONSE_HEADERS_COUNT = 50;
export const MAX_HEADER_NAME_BYTES = 256;
export const MAX_HEADER_VALUE_BYTES = 8 * 1024;
export const MAX_AGGREGATE_HEADER_BYTES = 256 * 1024;
export const BODYLESS_STATUS_CODES = new Set([204, 205, 304]);

const HTTP_HEADER_NAME_REGEX = /^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/;
const HTTP_HEADER_VALUE_REGEX = /^[\t\x20-\x7E\x80-\xFF]*$/;
const PROHIBITED_RESPONSE_HEADERS = new Set([
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
]);

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export interface HeaderRow {
  id: number;
  name: string;
  value: string;
}

export type FailureOptionValue = "" | ScenarioFailureType;

export function toFailureOptionValue(
  failureType: ScenarioFailureType | null | undefined,
): FailureOptionValue {
  return failureType ?? "";
}

export function headersRecordToRows(
  headers: Record<string, string> | null | undefined,
  nextIdRef: { current: number },
): HeaderRow[] {
  if (!headers) {
    return [];
  }
  return Object.entries(headers).map(([name, value]) => ({
    id: ++nextIdRef.current,
    name,
    value,
  }));
}

export interface DefaultScenarioValidationResult {
  payload?: UpdateScenarioInput;
  error?: string;
  errorField?: string;
}

export function validateDefaultScenarioForm(params: {
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
}): DefaultScenarioValidationResult {
  const trimmedStatus = params.statusCodeInput.trim();
  const parsedStatus = Number(trimmedStatus);
  if (
    !trimmedStatus ||
    !Number.isInteger(parsedStatus) ||
    parsedStatus < 200 ||
    parsedStatus > 599
  ) {
    return {
      error: "Status code must be an integer between 200 and 599",
      errorField: "statusCode",
    };
  }

  const trimmedDelay = params.delayMsInput.trim();
  const parsedDelay = Number(trimmedDelay);
  if (
    !trimmedDelay ||
    !Number.isInteger(parsedDelay) ||
    parsedDelay < 0 ||
    parsedDelay > 30000
  ) {
    return {
      error: "Delay must be an integer between 0 and 30000 ms",
      errorField: "delayMs",
    };
  }

  if (BODYLESS_STATUS_CODES.has(parsedStatus) && !params.noBody) {
    return {
      error: `Status code ${parsedStatus} cannot have a response body. Check "No response body (null)" to continue.`,
      errorField: "responseBody",
    };
  }

  const responseBody = params.noBody ? null : params.responseBodyInput;
  if (
    responseBody !== null &&
    utf8ByteLength(responseBody) > MAX_RESPONSE_BODY_BYTES
  ) {
    return {
      error: "Response body cannot exceed 1 MiB",
      errorField: "responseBody",
    };
  }

  if (params.headerRows.length > MAX_RESPONSE_HEADERS_COUNT) {
    return {
      error: `Response headers cannot exceed ${MAX_RESPONSE_HEADERS_COUNT} entries`,
    };
  }

  let responseHeaders: Record<string, string> | null = null;
  if (params.headerRows.length > 0) {
    const seenNames = new Set<string>();
    let totalHeaderBytes = 0;
    const record: Record<string, string> = {};

    for (const row of params.headerRows) {
      if (!row.name.trim()) {
        return {
          error: "Header name is required for all header rows",
          errorField: `headerName-${row.id}`,
        };
      }

      if (!HTTP_HEADER_NAME_REGEX.test(row.name)) {
        return {
          error: `Invalid HTTP header name: "${row.name}"`,
          errorField: `headerName-${row.id}`,
        };
      }

      const lowerName = row.name.toLowerCase();
      if (PROHIBITED_RESPONSE_HEADERS.has(lowerName)) {
        return {
          error: `HTTP header "${row.name}" is not allowed`,
          errorField: `headerName-${row.id}`,
        };
      }

      if (seenNames.has(lowerName)) {
        return {
          error: `Duplicate HTTP header name (case-insensitive): "${row.name}"`,
          errorField: `headerName-${row.id}`,
        };
      }
      seenNames.add(lowerName);

      const nameBytes = utf8ByteLength(row.name);
      if (nameBytes > MAX_HEADER_NAME_BYTES) {
        return {
          error: `HTTP header name "${row.name}" exceeds maximum size of 256 bytes`,
          errorField: `headerName-${row.id}`,
        };
      }

      if (!HTTP_HEADER_VALUE_REGEX.test(row.value)) {
        return {
          error: `Invalid character in HTTP header "${row.name}" value`,
          errorField: `headerValue-${row.id}`,
        };
      }

      const valueBytes = utf8ByteLength(row.value);
      if (valueBytes > MAX_HEADER_VALUE_BYTES) {
        return {
          error: `HTTP header "${row.name}" value exceeds maximum size of 8 KiB`,
          errorField: `headerValue-${row.id}`,
        };
      }

      totalHeaderBytes += nameBytes + valueBytes;
      // Define as an ordinary own property so special keys like "__proto__" are preserved
      Object.defineProperty(record, row.name, {
        value: row.value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    if (totalHeaderBytes > MAX_AGGREGATE_HEADER_BYTES) {
      return { error: "Aggregate response headers cannot exceed 256 KiB" };
    }

    responseHeaders = record;
  }

  return {
    payload: {
      statusCode: parsedStatus,
      responseBody,
      responseHeaders,
      delayMs: parsedDelay,
      failureType:
        params.failureTypeInput === "" ? null : params.failureTypeInput,
    },
  };
}

export const MIN_SCENARIO_NAME_LENGTH = 1;
export const MAX_SCENARIO_NAME_LENGTH = 100;
export const MIN_SCENARIO_PRIORITY = 1;
export const MAX_SCENARIO_PRIORITY = 1000;
export const MAX_CONDITION_PROPERTY_LENGTH = 255;
export const MAX_CONDITIONS_COUNT = 20;
export const MAX_CONDITION_VALUE_BYTES = 64 * 1024;
export const MAX_AGGREGATE_CONDITION_BYTES = 256 * 1024;

export type AllowedConditionSource = "query" | "body" | "header";
export type ConditionDraftOperator = ConditionOperator;
export type BodyConditionValueType = "string" | "number" | "boolean" | "null";

/**
 * UI draft for one conditional-scenario condition. It is deliberately
 * separate from `CreateScenarioConditionInput`: raw input strings stay in the
 * draft, and validation converts a draft into the API payload.
 */
export interface ConditionDraft {
  id: number;
  source: ConditionSource;
  operator: ConditionOperator;
  property: string;
  value: string;
  bodyValueType: BodyConditionValueType;
  booleanValue: "true" | "false";
}

export type ConditionDraftPatch = Partial<Omit<ConditionDraft, "id">>;

export function createConditionDraft(
  nextIdRef: { current: number },
): ConditionDraft {
  return {
    id: ++nextIdRef.current,
    source: "query",
    operator: "equals",
    property: "",
    value: "",
    bodyValueType: "string",
    booleanValue: "true",
  };
}

/**
 * Hydrates persisted API conditions into UI draft rows while preserving source,
 * operator, property, body value type, and value. Falls back to a single empty
 * draft if the input list is empty.
 */
export function conditionsToDrafts(
  conditions: ScenarioCondition[] | null | undefined,
  nextIdRef: { current: number },
): ConditionDraft[] {
  if (!conditions || conditions.length === 0) {
    return [createConditionDraft(nextIdRef)];
  }

  return conditions.map((condition) => {
    const id = ++nextIdRef.current;
    const isEquality =
      condition.operator === "equals" || condition.operator === "not_equals";

    if (!isEquality) {
      return {
        id,
        source: condition.source,
        operator: condition.operator,
        property: condition.property,
        value: "",
        bodyValueType: "string",
        booleanValue: "true",
      };
    }

    if (condition.source === "body") {
      if (condition.value === null) {
        return {
          id,
          source: condition.source,
          operator: condition.operator,
          property: condition.property,
          value: "",
          bodyValueType: "null",
          booleanValue: "true",
        };
      }
      if (typeof condition.value === "boolean") {
        return {
          id,
          source: condition.source,
          operator: condition.operator,
          property: condition.property,
          value: "",
          bodyValueType: "boolean",
          booleanValue: condition.value ? "true" : "false",
        };
      }
      if (typeof condition.value === "number") {
        return {
          id,
          source: condition.source,
          operator: condition.operator,
          property: condition.property,
          value: String(condition.value),
          bodyValueType: "number",
          booleanValue: "true",
        };
      }
      return {
        id,
        source: condition.source,
        operator: condition.operator,
        property: condition.property,
        value:
          typeof condition.value === "string"
            ? condition.value
            : condition.value === undefined
              ? ""
              : JSON.stringify(condition.value),
        bodyValueType: "string",
        booleanValue: "true",
      };
    }

    return {
      id,
      source: condition.source,
      operator: condition.operator,
      property: condition.property,
      value:
        typeof condition.value === "string"
          ? condition.value
          : condition.value === null || condition.value === undefined
            ? ""
            : String(condition.value),
      bodyValueType: "string",
      booleanValue: "true",
    };
  });
}

function buildScenarioConditionPayload(draft: ConditionDraft): {
  condition?: CreateScenarioConditionInput;
  serializedValueBytes?: number;
  error?: string;
  errorField?: string;
} {
  const trimmedProperty = draft.property.trim();
  if (!trimmedProperty) {
    return {
      error: "Condition property is required",
      errorField: `conditionProperty-${draft.id}`,
    };
  }
  if (trimmedProperty.length > MAX_CONDITION_PROPERTY_LENGTH) {
    return {
      error: `Condition property must be ${MAX_CONDITION_PROPERTY_LENGTH} characters or fewer`,
      errorField: `conditionProperty-${draft.id}`,
    };
  }

  const condition: CreateScenarioConditionInput = {
    source: draft.source,
    property: trimmedProperty,
    operator: draft.operator,
  };

  if (draft.operator !== "equals" && draft.operator !== "not_equals") {
    return { condition, serializedValueBytes: 0 };
  }

  if (
    draft.source === "query" ||
    draft.source === "header" ||
    draft.source === "path_param"
  ) {
    condition.value = draft.value;
  } else {
    switch (draft.bodyValueType) {
      case "string":
        condition.value = draft.value;
        break;
      case "number": {
        const trimmedNumber = draft.value.trim();
        const parsedNumber = Number(trimmedNumber);
        if (!trimmedNumber || !Number.isFinite(parsedNumber)) {
          return {
            error: "Condition value must be a valid finite number",
            errorField: `conditionValue-${draft.id}`,
          };
        }
        condition.value = parsedNumber;
        break;
      }
      case "boolean":
        condition.value = draft.booleanValue === "true";
        break;
      case "null":
        condition.value = null;
        break;
    }
  }

  const serializedValue = JSON.stringify(condition.value);
  const serializedValueBytes = utf8ByteLength(serializedValue);
  if (serializedValueBytes > MAX_CONDITION_VALUE_BYTES) {
    return {
      error: "Condition value cannot exceed 64 KiB serialized JSON",
      errorField: `conditionValue-${draft.id}`,
    };
  }

  return { condition, serializedValueBytes };
}

export interface ConditionalScenarioValidationResult {
  createPayload?: CreateScenarioInput;
  updatePayload?: UpdateScenarioInput;
  error?: string;
  errorField?: string;
}

export function validateConditionalScenarioForm(params: {
  mode: "create" | "edit";
  nameInput: string;
  priorityInput: string;
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
  conditionDrafts?: ConditionDraft[];
  conditionSource?: AllowedConditionSource;
  conditionOperator?: ConditionOperator;
  conditionPropertyInput?: string;
  conditionValueInput?: string;
  bodyValueType?: BodyConditionValueType;
  conditionBooleanValue?: "true" | "false";
}): ConditionalScenarioValidationResult {
  const trimmedName = params.nameInput.trim();
  if (trimmedName.length < MIN_SCENARIO_NAME_LENGTH) {
    return { error: "Scenario name is required", errorField: "scenarioName" };
  }
  if (trimmedName.length > MAX_SCENARIO_NAME_LENGTH) {
    return {
      error: `Scenario name must be ${MAX_SCENARIO_NAME_LENGTH} characters or fewer`,
      errorField: "scenarioName",
    };
  }

  const trimmedPriority = params.priorityInput.trim();
  const parsedPriority = Number(trimmedPriority);
  if (
    !trimmedPriority ||
    !Number.isInteger(parsedPriority) ||
    parsedPriority < MIN_SCENARIO_PRIORITY ||
    parsedPriority > MAX_SCENARIO_PRIORITY
  ) {
    return {
      error: `Priority must be an integer between ${MIN_SCENARIO_PRIORITY} and ${MAX_SCENARIO_PRIORITY}`,
      errorField: "scenarioPriority",
    };
  }

  const responseValidation = validateDefaultScenarioForm({
    statusCodeInput: params.statusCodeInput,
    delayMsInput: params.delayMsInput,
    failureTypeInput: params.failureTypeInput,
    noBody: params.noBody,
    responseBodyInput: params.responseBodyInput,
    headerRows: params.headerRows,
  });

  if (responseValidation.error || !responseValidation.payload) {
    return {
      error: responseValidation.error ?? "Invalid response settings",
      errorField: responseValidation.errorField,
    };
  }

  const commonPayload = {
    name: trimmedName,
    priority: parsedPriority,
    statusCode: responseValidation.payload.statusCode,
    responseBody: responseValidation.payload.responseBody,
    responseHeaders: responseValidation.payload.responseHeaders,
    delayMs: responseValidation.payload.delayMs,
    failureType: responseValidation.payload.failureType,
  };

  if (params.conditionDrafts !== undefined) {
    if (params.conditionDrafts.length < 1) {
      return { error: "At least one condition is required" };
    }
    if (params.conditionDrafts.length > MAX_CONDITIONS_COUNT) {
      return {
        error: `Scenarios can have at most ${MAX_CONDITIONS_COUNT} conditions`,
      };
    }

    const conditions: CreateScenarioConditionInput[] = [];
    let aggregateConditionBytes = 0;

    for (const draft of params.conditionDrafts) {
      const built = buildScenarioConditionPayload(draft);
      if (built.error || !built.condition) {
        return {
          error: built.error ?? "Invalid condition",
          errorField: built.errorField,
        };
      }
      aggregateConditionBytes += built.serializedValueBytes ?? 0;
      conditions.push(built.condition);
    }

    if (aggregateConditionBytes > MAX_AGGREGATE_CONDITION_BYTES) {
      return {
        error:
          "Aggregate condition values cannot exceed 256 KiB serialized JSON",
      };
    }

    if (params.mode === "edit") {
      return { updatePayload: { ...commonPayload, conditions } };
    }

    return { createPayload: { ...commonPayload, conditions } };
  }

  if (params.mode === "edit") {
    return { updatePayload: { ...commonPayload } };
  }

  // Legacy single-condition inputs, kept for callers that still pass the
  // original flat form fields (for example the old drawer's tests).
  const legacyBuilt = buildScenarioConditionPayload({
    id: 0,
    source: params.conditionSource ?? "query",
    operator: params.conditionOperator ?? "equals",
    property: params.conditionPropertyInput ?? "",
    value: params.conditionValueInput ?? "",
    bodyValueType: params.bodyValueType ?? "string",
    booleanValue: params.conditionBooleanValue ?? "true",
  });

  if (legacyBuilt.error || !legacyBuilt.condition) {
    return { error: legacyBuilt.error ?? "Invalid condition" };
  }

  return {
    createPayload: { ...commonPayload, conditions: [legacyBuilt.condition] },
  };
}
