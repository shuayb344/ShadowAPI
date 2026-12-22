import { describe, expect, it } from "vitest";

import {
  BODYLESS_STATUS_CODES,
  MAX_AGGREGATE_CONDITION_BYTES,
  MAX_AGGREGATE_HEADER_BYTES,
  MAX_CONDITION_PROPERTY_LENGTH,
  MAX_CONDITION_VALUE_BYTES,
  MAX_CONDITIONS_COUNT,
  MAX_HEADER_NAME_BYTES,
  MAX_HEADER_VALUE_BYTES,
  MAX_RESPONSE_BODY_BYTES,
  MAX_RESPONSE_HEADERS_COUNT,
  MAX_SCENARIO_NAME_LENGTH,
  MAX_SCENARIO_PRIORITY,
  MIN_SCENARIO_PRIORITY,
  conditionsToDrafts,
  headersRecordToRows,
  toFailureOptionValue,
  validateConditionalScenarioForm,
  validateDefaultScenarioForm,
  type ConditionDraft,
  type HeaderRow,
} from "../scenario-form";

function defaultFormParams(
  overrides: Partial<Parameters<typeof validateDefaultScenarioForm>[0]> = {},
): Parameters<typeof validateDefaultScenarioForm>[0] {
  return {
    statusCodeInput: "200",
    delayMsInput: "0",
    failureTypeInput: "",
    noBody: true,
    responseBodyInput: "",
    headerRows: [],
    ...overrides,
  };
}

function conditionalFormParams(
  overrides: Partial<Parameters<typeof validateConditionalScenarioForm>[0]> = {},
): Parameters<typeof validateConditionalScenarioForm>[0] {
  return {
    mode: "create",
    nameInput: "rate-limited",
    priorityInput: "100",
    statusCodeInput: "200",
    delayMsInput: "0",
    failureTypeInput: "",
    noBody: true,
    responseBodyInput: "",
    headerRows: [],
    conditionSource: "query",
    conditionOperator: "equals",
    conditionPropertyInput: "role",
    conditionValueInput: "admin",
    bodyValueType: "string",
    conditionBooleanValue: "true",
    ...overrides,
  };
}

function conditionDraft(
  overrides: Partial<ConditionDraft> = {},
): ConditionDraft {
  return {
    id: 1,
    source: "query",
    operator: "equals",
    property: "role",
    value: "admin",
    bodyValueType: "string",
    booleanValue: "true",
    ...overrides,
  };
}

function headerRows(count: number, value = "v"): HeaderRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    name: `x-header-${index + 1}`,
    value,
  }));
}

describe("scenario-form constants", () => {
  it("keeps the existing response and scenario limits", () => {
    expect(MAX_RESPONSE_BODY_BYTES).toBe(1024 * 1024);
    expect(MAX_RESPONSE_HEADERS_COUNT).toBe(50);
    expect(MAX_HEADER_NAME_BYTES).toBe(256);
    expect(MAX_HEADER_VALUE_BYTES).toBe(8 * 1024);
    expect(MAX_AGGREGATE_HEADER_BYTES).toBe(256 * 1024);
    expect(MAX_SCENARIO_NAME_LENGTH).toBe(100);
    expect(MIN_SCENARIO_PRIORITY).toBe(1);
    expect(MAX_SCENARIO_PRIORITY).toBe(1000);
    expect(MAX_CONDITION_PROPERTY_LENGTH).toBe(255);
    expect(MAX_CONDITION_VALUE_BYTES).toBe(64 * 1024);
    expect(MAX_AGGREGATE_CONDITION_BYTES).toBe(256 * 1024);
    expect([...BODYLESS_STATUS_CODES]).toEqual([204, 205, 304]);
  });
});

describe("headersRecordToRows", () => {
  it("returns an empty list for missing headers", () => {
    const nextIdRef = { current: 0 };
    expect(headersRecordToRows(null, nextIdRef)).toEqual([]);
    expect(headersRecordToRows(undefined, nextIdRef)).toEqual([]);
    expect(nextIdRef.current).toBe(0);
  });

  it("maps a header record to rows and keeps entry order", () => {
    const nextIdRef = { current: 0 };

    expect(
      headersRecordToRows(
        { "content-type": "application/json", "x-debug": "1" },
        nextIdRef,
      ),
    ).toEqual([
      { id: 1, name: "content-type", value: "application/json" },
      { id: 2, name: "x-debug", value: "1" },
    ]);
    expect(nextIdRef.current).toBe(2);
  });

  it("continues ids from the current ref value", () => {
    const nextIdRef = { current: 7 };

    expect(headersRecordToRows({ "x-one": "a" }, nextIdRef)).toEqual([
      { id: 8, name: "x-one", value: "a" },
    ]);
    expect(nextIdRef.current).toBe(8);
  });
});

describe("toFailureOptionValue", () => {
  it("maps null and undefined to the empty option", () => {
    expect(toFailureOptionValue(null)).toBe("");
    expect(toFailureOptionValue(undefined)).toBe("");
  });

  it("passes through each failure type", () => {
    expect(toFailureOptionValue("http_error")).toBe("http_error");
    expect(toFailureOptionValue("timeout")).toBe("timeout");
    expect(toFailureOptionValue("connection_reset")).toBe("connection_reset");
  });
});

describe("validateDefaultScenarioForm", () => {
  it("returns a response-only payload with no priority, conditions, or name", () => {
    const result = validateDefaultScenarioForm(defaultFormParams());

    expect(result.error).toBeUndefined();
    expect(result.payload).toEqual({
      statusCode: 200,
      responseBody: null,
      responseHeaders: null,
      delayMs: 0,
      failureType: null,
    });
    expect(result.payload && "priority" in result.payload).toBe(false);
    expect(result.payload && "conditions" in result.payload).toBe(false);
    expect(result.payload && "name" in result.payload).toBe(false);
  });

  it("keeps an empty string body distinct from a null body", () => {
    const emptyString = validateDefaultScenarioForm(
      defaultFormParams({ noBody: false, responseBodyInput: "" }),
    );
    expect(emptyString.payload?.responseBody).toBe("");

    const nullBody = validateDefaultScenarioForm(
      defaultFormParams({ noBody: true, responseBodyInput: "ignored" }),
    );
    expect(nullBody.payload?.responseBody).toBeNull();
  });

  it("accepts a failure type and trimmed numeric inputs", () => {
    const result = validateDefaultScenarioForm(
      defaultFormParams({
        statusCodeInput: " 201 ",
        delayMsInput: " 150 ",
        failureTypeInput: "http_error",
        noBody: false,
        responseBodyInput: '{"ok":true}',
      }),
    );

    expect(result.payload).toEqual({
      statusCode: 201,
      responseBody: '{"ok":true}',
      responseHeaders: null,
      delayMs: 150,
      failureType: "http_error",
    });
  });

  it("accepts the status and delay boundary values", () => {
    expect(
      validateDefaultScenarioForm(
        defaultFormParams({ statusCodeInput: "200", delayMsInput: "0" }),
      ).payload,
    ).toMatchObject({ statusCode: 200, delayMs: 0 });

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({ statusCodeInput: "599", delayMsInput: "30000" }),
      ).payload,
    ).toMatchObject({ statusCode: 599, delayMs: 30000 });
  });

  it("rejects non-integer and out-of-range status codes and delays", () => {
    for (const statusCodeInput of ["", "199", "600", "200.5", "abc"]) {
      expect(
        validateDefaultScenarioForm(defaultFormParams({ statusCodeInput }))
          .error,
      ).toBe("Status code must be an integer between 200 and 599");
    }

    for (const delayMsInput of ["", "-1", "30001", "12.5", "abc"]) {
      expect(
        validateDefaultScenarioForm(defaultFormParams({ delayMsInput })).error,
      ).toBe("Delay must be an integer between 0 and 30000 ms");
    }
  });

  it("requires a null body for 204, 205, and 304", () => {
    for (const statusCodeInput of ["204", "205", "304"]) {
      expect(
        validateDefaultScenarioForm(
          defaultFormParams({
            statusCodeInput,
            noBody: false,
            responseBodyInput: "body",
          }),
        ).error,
      ).toBe(
        `Status code ${statusCodeInput} cannot have a response body. Check "No response body (null)" to continue.`,
      );

      expect(
        validateDefaultScenarioForm(
          defaultFormParams({ statusCodeInput, noBody: true }),
        ).payload,
      ).toMatchObject({ statusCode: Number(statusCodeInput), responseBody: null });
    }
  });

  it("rejects a body larger than 1 MiB and accepts exactly 1 MiB", () => {
    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          noBody: false,
          responseBodyInput: "a".repeat(MAX_RESPONSE_BODY_BYTES),
        }),
      ).error,
    ).toBeUndefined();

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          noBody: false,
          responseBodyInput: "a".repeat(MAX_RESPONSE_BODY_BYTES + 1),
        }),
      ).error,
    ).toBe("Response body cannot exceed 1 MiB");
  });

  it("converts header rows and preserves __proto__ as an own property", () => {
    const result = validateDefaultScenarioForm(
      defaultFormParams({
        headerRows: [
          { id: 1, name: "content-type", value: "application/json" },
          { id: 2, name: "__proto__", value: "custom-value" },
        ],
      }),
    );

    const headers = result.payload?.responseHeaders;
    expect(headers).not.toBeNull();
    expect(headers?.["content-type"]).toBe("application/json");
    expect(Object.prototype.hasOwnProperty.call(headers, "__proto__")).toBe(
      true,
    );
    expect(JSON.stringify(headers)).toBe(
      '{"content-type":"application/json","__proto__":"custom-value"}',
    );
  });

  it("rejects missing, invalid, prohibited, and duplicate header names", () => {
    expect(
      validateDefaultScenarioForm(
        defaultFormParams({ headerRows: [{ id: 1, name: "  ", value: "v" }] }),
      ).error,
    ).toBe("Header name is required for all header rows");

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [{ id: 1, name: "Invalid Header", value: "v" }],
        }),
      ).error,
    ).toBe('Invalid HTTP header name: "Invalid Header"');

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [{ id: 1, name: "Transfer-Encoding", value: "chunked" }],
        }),
      ).error,
    ).toBe('HTTP header "Transfer-Encoding" is not allowed');

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [
            { id: 1, name: "X-Custom", value: "a" },
            { id: 2, name: "x-custom", value: "b" },
          ],
        }),
      ).error,
    ).toBe('Duplicate HTTP header name (case-insensitive): "x-custom"');
  });

  it("enforces header count, name bytes, value bytes, and aggregate limits", () => {
    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: headerRows(MAX_RESPONSE_HEADERS_COUNT + 1),
        }),
      ).error,
    ).toBe("Response headers cannot exceed 50 entries");

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [{ id: 1, name: "x".repeat(257), value: "v" }],
        }),
      ).error,
    ).toBe(
      `HTTP header name "${"x".repeat(257)}" exceeds maximum size of 256 bytes`,
    );

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [
            { id: 1, name: "X-Custom", value: "v".repeat(8 * 1024 + 1) },
          ],
        }),
      ).error,
    ).toBe('HTTP header "X-Custom" value exceeds maximum size of 8 KiB');

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: headerRows(33, "v".repeat(8 * 1024)),
        }),
      ).error,
    ).toBe("Aggregate response headers cannot exceed 256 KiB");
  });

  it("rejects control characters in header values and accepts empty values", () => {
    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [{ id: 1, name: "X-Custom", value: "bad\x07value" }],
        }),
      ).error,
    ).toBe('Invalid character in HTTP header "X-Custom" value');

    expect(
      validateDefaultScenarioForm(
        defaultFormParams({
          headerRows: [{ id: 1, name: "X-Custom", value: "" }],
        }),
      ).payload?.responseHeaders,
    ).toEqual({ "X-Custom": "" });
  });
});

describe("validateConditionalScenarioForm", () => {
  it("builds a create payload with a trimmed query condition", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        nameInput: "  Admin query  ",
        conditionPropertyInput: "  role  ",
        conditionValueInput: "admin",
      }),
    );

    expect(result.error).toBeUndefined();
    expect(result.createPayload).toEqual({
      name: "Admin query",
      priority: 100,
      statusCode: 200,
      responseBody: null,
      responseHeaders: null,
      delayMs: 0,
      failureType: null,
      conditions: [
        { source: "query", property: "role", operator: "equals", value: "admin" },
      ],
    });
    expect(result.updatePayload).toBeUndefined();
  });

  it("keeps query and header equality values as strings", () => {
    const headerCondition = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionSource: "header",
        conditionOperator: "not_equals",
        conditionPropertyInput: "x-api-version",
        conditionValueInput: "1",
      }),
    );

    expect(headerCondition.createPayload?.conditions).toEqual([
      {
        source: "header",
        property: "x-api-version",
        operator: "not_equals",
        value: "1",
      },
    ]);
  });

  it("converts body condition value types", () => {
    const asNumber = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionSource: "body",
        bodyValueType: "number",
        conditionValueInput: " 42 ",
      }),
    );
    expect(asNumber.createPayload?.conditions[0].value).toBe(42);

    const asBoolean = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionSource: "body",
        bodyValueType: "boolean",
        conditionBooleanValue: "false",
      }),
    );
    expect(asBoolean.createPayload?.conditions[0].value).toBe(false);

    const asNull = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionSource: "body",
        bodyValueType: "null",
        conditionValueInput: "ignored",
      }),
    );
    expect(asNull.createPayload?.conditions[0].value).toBeNull();

    const asString = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionSource: "body",
        bodyValueType: "string",
        conditionValueInput: "admin",
      }),
    );
    expect(asString.createPayload?.conditions[0].value).toBe("admin");
  });

  it("rejects invalid body numbers", () => {
    for (const conditionValueInput of ["", "   ", "abc", "Infinity"]) {
      expect(
        validateConditionalScenarioForm(
          conditionalFormParams({
            conditionSource: "body",
            bodyValueType: "number",
            conditionValueInput,
          }),
        ).error,
      ).toBe("Condition value must be a valid finite number");
    }
  });

  it("omits the value for exists and not_exists operators", () => {
    for (const conditionOperator of ["exists", "not_exists"] as const) {
      const result = validateConditionalScenarioForm(
        conditionalFormParams({
          conditionOperator,
          conditionValueInput: "ignored",
        }),
      );

      const condition = result.createPayload?.conditions[0];
      expect(condition?.operator).toBe(conditionOperator);
      expect(condition && "value" in condition).toBe(false);
    }
  });

  it("validates scenario name and priority boundaries", () => {
    expect(
      validateConditionalScenarioForm(conditionalFormParams({ nameInput: "   " }))
        .error,
    ).toBe("Scenario name is required");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ nameInput: "a".repeat(101) }),
      ).error,
    ).toBe("Scenario name must be 100 characters or fewer");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ nameInput: "a".repeat(100) }),
      ).createPayload?.name,
    ).toBe("a".repeat(100));

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ nameInput: "a" }),
      ).createPayload?.name,
    ).toBe("a");

    for (const priorityInput of ["", "0", "1001", "12.5", "-5", "abc"]) {
      expect(
        validateConditionalScenarioForm(
          conditionalFormParams({ priorityInput }),
        ).error,
      ).toBe("Priority must be an integer between 1 and 1000");
    }

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ priorityInput: "1" }),
      ).createPayload?.priority,
    ).toBe(1);

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ priorityInput: "1000" }),
      ).createPayload?.priority,
    ).toBe(1000);
  });

  it("validates the condition property length", () => {
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionPropertyInput: "" }),
      ).error,
    ).toBe("Condition property is required");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionPropertyInput: "   " }),
      ).error,
    ).toBe("Condition property is required");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionPropertyInput: "p".repeat(256) }),
      ).error,
    ).toBe("Condition property must be 255 characters or fewer");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionPropertyInput: "p".repeat(255) }),
      ).createPayload?.conditions[0].property,
    ).toBe("p".repeat(255));
  });

  it("builds an edit payload without conditions and ignores the condition property", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        mode: "edit",
        nameInput: "edited name",
        priorityInput: "800",
        conditionPropertyInput: "",
        conditionValueInput: "",
      }),
    );

    expect(result.error).toBeUndefined();
    expect(result.createPayload).toBeUndefined();
    expect(result.updatePayload).toEqual({
      name: "edited name",
      priority: 800,
      statusCode: 200,
      responseBody: null,
      responseHeaders: null,
      delayMs: 0,
      failureType: null,
    });
    expect(
      result.updatePayload && "conditions" in result.updatePayload,
    ).toBe(false);
  });

  it("applies response validation in create and edit modes", () => {
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ statusCodeInput: "199" }),
      ).error,
    ).toBe("Status code must be an integer between 200 and 599");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ mode: "edit", delayMsInput: "30001" }),
      ).error,
    ).toBe("Delay must be an integer between 0 and 30000 ms");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ statusCodeInput: "204", noBody: false }),
      ).error,
    ).toBe(
      'Status code 204 cannot have a response body. Check "No response body (null)" to continue.',
    );
  });

  it("passes header rows into the shared response payload", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        headerRows: [{ id: 1, name: "retry-after", value: "60" }],
      }),
    );

    expect(result.createPayload?.responseHeaders).toEqual({
      "retry-after": "60",
    });
  });
});

describe("validateConditionalScenarioForm with condition drafts", () => {
  it("builds multiple valid conditions in display order", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft(),
          conditionDraft({
            id: 2,
            source: "header",
            property: "  x-debug  ",
            operator: "exists",
            value: "ignored",
          }),
          conditionDraft({
            id: 3,
            source: "body",
            property: "count",
            operator: "not_equals",
            bodyValueType: "number",
            value: " 7 ",
          }),
        ],
      }),
    );

    expect(result.error).toBeUndefined();
    expect(result.createPayload?.conditions).toEqual([
      { source: "query", property: "role", operator: "equals", value: "admin" },
      { source: "header", property: "x-debug", operator: "exists" },
      {
        source: "body",
        property: "count",
        operator: "not_equals",
        value: 7,
      },
    ]);
  });

  it("rejects an empty condition array", () => {
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionDrafts: [] }),
      ).error,
    ).toBe("At least one condition is required");
  });

  it("rejects more than the maximum number of conditions", () => {
    const drafts = Array.from({ length: MAX_CONDITIONS_COUNT + 1 }, (_, i) =>
      conditionDraft({ id: i + 1, property: `p-${i + 1}` }),
    );

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionDrafts: drafts }),
      ).error,
    ).toBe("Scenarios can have at most 20 conditions");

    const atMaximum = drafts.slice(0, MAX_CONDITIONS_COUNT);
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({ conditionDrafts: atMaximum }),
      ).createPayload?.conditions,
    ).toHaveLength(MAX_CONDITIONS_COUNT);
  });

  it("validates every condition property", () => {
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          conditionDrafts: [conditionDraft(), conditionDraft({ id: 2, property: "   " })],
        }),
      ).error,
    ).toBe("Condition property is required");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          conditionDrafts: [
            conditionDraft(),
            conditionDraft({ id: 2, property: "p".repeat(256) }),
          ],
        }),
      ).error,
    ).toBe("Condition property must be 255 characters or fewer");
  });

  it("converts body values and rejects invalid numbers per condition", () => {
    const asNumber = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({
            source: "body",
            bodyValueType: "number",
            value: " -3.5 ",
          }),
        ],
      }),
    );
    expect(asNumber.createPayload?.conditions[0].value).toBe(-3.5);

    const asBoolean = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({
            source: "body",
            bodyValueType: "boolean",
            booleanValue: "false",
          }),
        ],
      }),
    );
    expect(asBoolean.createPayload?.conditions[0].value).toBe(false);

    const asNull = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({
            source: "body",
            bodyValueType: "null",
            value: "ignored",
          }),
        ],
      }),
    );
    expect(asNull.createPayload?.conditions[0].value).toBeNull();

    for (const value of ["", "   ", "abc", "Infinity"]) {
      expect(
        validateConditionalScenarioForm(
          conditionalFormParams({
            conditionDrafts: [
              conditionDraft({ source: "body", bodyValueType: "number", value }),
            ],
          }),
        ).error,
      ).toBe("Condition value must be a valid finite number");
    }
  });

  it("omits the value for exists and not_exists in any condition", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({ id: 1, operator: "exists", value: "ignored" }),
          conditionDraft({
            id: 2,
            source: "body",
            operator: "not_exists",
            value: "ignored",
          }),
        ],
      }),
    );

    for (const condition of result.createPayload?.conditions ?? []) {
      expect("value" in condition).toBe(false);
    }
  });

  it("keeps query and header equality values as strings from drafts", () => {
    const result = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({ id: 1, source: "header", property: "x-api-version", value: "1" }),
          conditionDraft({ id: 2, source: "query", property: "page", value: "2" }),
        ],
      }),
    );

    expect(result.createPayload?.conditions).toEqual([
      {
        source: "header",
        property: "x-api-version",
        operator: "equals",
        value: "1",
      },
      { source: "query", property: "page", operator: "equals", value: "2" },
    ]);
  });

  it("enforces the 64 KiB serialized JSON limit per condition value", () => {
    const exactMax = "a".repeat(MAX_CONDITION_VALUE_BYTES - 2);
    const atLimit = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [conditionDraft({ value: exactMax })],
      }),
    );
    expect(atLimit.error).toBeUndefined();
    expect(atLimit.createPayload?.conditions[0].value).toBe(exactMax);

    const oneByteOver = "a".repeat(MAX_CONDITION_VALUE_BYTES - 1);
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          conditionDrafts: [conditionDraft({ value: oneByteOver })],
        }),
      ).error,
    ).toBe("Condition value cannot exceed 64 KiB serialized JSON");

    // 16,384 4-byte emoji = 65,536 UTF-8 bytes + 2 quote bytes = 65,538 bytes
    const multiByteOver = "😀".repeat(16384);
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          conditionDrafts: [
            conditionDraft({ source: "body", value: multiByteOver }),
          ],
        }),
      ).error,
    ).toBe("Condition value cannot exceed 64 KiB serialized JSON");

    // exists / not_exists omit the value, so draft.value is ignored
    const existsWithLargeValue = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          conditionDraft({
            operator: "exists",
            value: "a".repeat(MAX_CONDITION_VALUE_BYTES + 100),
          }),
        ],
      }),
    );
    expect(existsWithLargeValue.error).toBeUndefined();
  });

  it("enforces the 256 KiB aggregate serialized JSON limit across conditions", () => {
    const maxSingleValue = "a".repeat(MAX_CONDITION_VALUE_BYTES - 2);
    const fourAtMax = Array.from({ length: 4 }, (_, index) =>
      conditionDraft({
        id: index + 1,
        property: `p-${index + 1}`,
        value: maxSingleValue,
      }),
    );

    // 4 * 65,536 = 262,144 bytes === 256 KiB
    const atAggregateLimit = validateConditionalScenarioForm(
      conditionalFormParams({ conditionDrafts: fourAtMax }),
    );
    expect(atAggregateLimit.error).toBeUndefined();
    expect(atAggregateLimit.createPayload?.conditions).toHaveLength(4);

    // Adding an exists condition contributes 0 serialized value bytes
    const withExistsAtLimit = validateConditionalScenarioForm(
      conditionalFormParams({
        conditionDrafts: [
          ...fourAtMax,
          conditionDraft({ id: 5, property: "p-5", operator: "exists" }),
        ],
      }),
    );
    expect(withExistsAtLimit.error).toBeUndefined();

    // Adding an equality condition with "x" (3 serialized bytes) exceeds 256 KiB
    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          conditionDrafts: [
            ...fourAtMax,
            conditionDraft({ id: 5, property: "p-5", value: "x" }),
          ],
        }),
      ).error,
    ).toBe("Aggregate condition values cannot exceed 256 KiB serialized JSON");
  });
});

describe("conditionsToDrafts and edit-mode condition payloads", () => {
  it("hydrates string, number, boolean, null, exists, not_exists, and legacy path_param conditions", () => {
    const nextIdRef = { current: 0 };
    const drafts = conditionsToDrafts(
      [
        {
          id: "c1",
          scenarioId: "s1",
          source: "query",
          property: "role",
          operator: "equals",
          value: "admin",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "c2",
          scenarioId: "s1",
          source: "body",
          property: "count",
          operator: "equals",
          value: 42,
          createdAt: "2026-12-01T00:00:01.000Z",
        },
        {
          id: "c3",
          scenarioId: "s1",
          source: "body",
          property: "active",
          operator: "not_equals",
          value: false,
          createdAt: "2026-12-01T00:00:02.000Z",
        },
        {
          id: "c4",
          scenarioId: "s1",
          source: "body",
          property: "deletedAt",
          operator: "equals",
          value: null,
          createdAt: "2026-12-01T00:00:03.000Z",
        },
        {
          id: "c5",
          scenarioId: "s1",
          source: "header",
          property: "x-debug",
          operator: "exists",
          value: null,
          createdAt: "2026-12-01T00:00:04.000Z",
        },
        {
          id: "c6",
          scenarioId: "s1",
          source: "body",
          property: "legacy",
          operator: "not_exists",
          value: null,
          createdAt: "2026-12-01T00:00:05.000Z",
        },
        {
          id: "c7",
          scenarioId: "s1",
          source: "path_param",
          property: "id",
          operator: "equals",
          value: "123",
          createdAt: "2026-12-01T00:00:06.000Z",
        },
      ],
      nextIdRef,
    );

    expect(drafts).toEqual([
      {
        id: 1,
        source: "query",
        operator: "equals",
        property: "role",
        value: "admin",
        bodyValueType: "string",
        booleanValue: "true",
      },
      {
        id: 2,
        source: "body",
        operator: "equals",
        property: "count",
        value: "42",
        bodyValueType: "number",
        booleanValue: "true",
      },
      {
        id: 3,
        source: "body",
        operator: "not_equals",
        property: "active",
        value: "",
        bodyValueType: "boolean",
        booleanValue: "false",
      },
      {
        id: 4,
        source: "body",
        operator: "equals",
        property: "deletedAt",
        value: "",
        bodyValueType: "null",
        booleanValue: "true",
      },
      {
        id: 5,
        source: "header",
        operator: "exists",
        property: "x-debug",
        value: "",
        bodyValueType: "string",
        booleanValue: "true",
      },
      {
        id: 6,
        source: "body",
        operator: "not_exists",
        property: "legacy",
        value: "",
        bodyValueType: "string",
        booleanValue: "true",
      },
      {
        id: 7,
        source: "path_param",
        operator: "equals",
        property: "id",
        value: "123",
        bodyValueType: "string",
        booleanValue: "true",
      },
    ]);
  });

  it("includes edited, added, and remaining conditions in edit mode updatePayload and enforces 1-20 limit", () => {
    const updated = validateConditionalScenarioForm(
      conditionalFormParams({
        mode: "edit",
        conditionDrafts: [
          conditionDraft({
            id: 1,
            source: "body",
            operator: "equals",
            property: "plan",
            bodyValueType: "string",
            value: "pro",
          }),
          conditionDraft({
            id: 2,
            source: "header",
            operator: "exists",
            property: "x-trace",
          }),
        ],
      }),
    );

    expect(updated.error).toBeUndefined();
    expect(updated.updatePayload?.conditions).toEqual([
      { source: "body", property: "plan", operator: "equals", value: "pro" },
      { source: "header", property: "x-trace", operator: "exists" },
    ]);

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          mode: "edit",
          conditionDrafts: [],
        }),
      ).error,
    ).toBe("At least one condition is required");

    expect(
      validateConditionalScenarioForm(
        conditionalFormParams({
          mode: "edit",
          conditionDrafts: Array.from(
            { length: MAX_CONDITIONS_COUNT + 1 },
            (_, idx) => conditionDraft({ id: idx + 1, property: `p-${idx + 1}` }),
          ),
        }),
      ).error,
    ).toBe(`Scenarios can have at most ${MAX_CONDITIONS_COUNT} conditions`);
  });
});
