"use client";

import { Fragment } from "react";

import type { ConditionSource } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import {
  MAX_CONDITIONS_COUNT,
  type BodyConditionValueType,
  type ConditionDraft,
  type ConditionDraftPatch,
  type ConditionDraftOperator,
} from "./scenario-form";

export interface ScenarioConditionFieldsProps {
  /** Parent-owned condition drafts, in display order. */
  conditions: ConditionDraft[];
  /** Parent-owned disabled flag: submitting or missing form target. */
  disabled: boolean;
  /** Optional field key from validation (`conditionProperty-<id>`, `conditionValue-<id>`). */
  errorField?: string | null;
  /** Optional ID of the parent summary alert for `aria-describedby`. */
  errorSummaryId?: string;
  onAddCondition: () => void;
  onRemoveCondition: (conditionId: number) => void;
  onConditionChange: (
    conditionId: number,
    patch: ConditionDraftPatch,
  ) => void;
}

const SOURCE_OPTIONS: Array<{
  value: "query" | "body" | "header";
  label: string;
}> = [
  { value: "query", label: "Query parameter (query)" },
  { value: "body", label: "Request body (body)" },
  { value: "header", label: "Request header (header)" },
];

const OPERATOR_OPTIONS: Array<{
  value: ConditionDraftOperator;
  label: string;
}> = [
  { value: "equals", label: "Equals (equals)" },
  { value: "not_equals", label: "Not equals (not_equals)" },
  { value: "exists", label: "Exists (exists)" },
  { value: "not_exists", label: "Does not exist (not_exists)" },
];

const BODY_VALUE_TYPE_OPTIONS: Array<{
  value: BodyConditionValueType;
  label: string;
}> = [
  { value: "string", label: "String" },
  { value: "number", label: "Number" },
  { value: "boolean", label: "Boolean" },
  { value: "null", label: "Null" },
];

/**
 * Controlled editor for the conditions of a conditional scenario. The parent
 * owns the draft array, validation, and API payload construction; this
 * component only renders the controls and reports changes.
 */
export function ScenarioConditionFields({
  conditions,
  disabled,
  errorField = null,
  errorSummaryId,
  onAddCondition,
  onRemoveCondition,
  onConditionChange,
}: ScenarioConditionFieldsProps) {
  const isAtMax = conditions.length >= MAX_CONDITIONS_COUNT;
  const canRemove = conditions.length > 1;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="type-card-title text-foreground">
          Matching Conditions
        </h3>
        <p className="type-supporting">
          All conditions are evaluated using strict AND semantics: a request
          must match every condition before this scenario applies. Up to{" "}
          {MAX_CONDITIONS_COUNT} conditions.
        </p>
      </div>

      <div className="border-y border-border">
        {conditions.map((condition, index) => {
          const number = index + 1;
          const isEqualityOperator =
            condition.operator === "equals" ||
            condition.operator === "not_equals";
          const isBodyCondition = condition.source === "body";
          const isLegacyPathParam = condition.source === "path_param";
          const propertyInvalid =
            errorField === `conditionProperty-${condition.id}`;
          const valueInvalid = errorField === `conditionValue-${condition.id}`;

          return (
            <Fragment key={condition.id}>
              {index > 0 && (
                <div className="flex items-center gap-3 border-t border-border py-1.5">
                  <span className="type-technical-label">AND</span>
                  <span aria-hidden="true" className="h-px flex-1 bg-border" />
                </div>
              )}

              <div
                role="group"
                aria-label={`Condition ${number}`}
                className={`space-y-3 py-4 ${index > 0 ? "border-t border-border" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="type-technical-label">
                    Condition {number}
                  </h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-10 px-3 sm:h-8"
                    disabled={disabled || !canRemove}
                    aria-label={`Remove Condition ${number}`}
                    onClick={() => onRemoveCondition(condition.id)}
                  >
                    Remove
                  </Button>
                </div>

                {isLegacyPathParam && (
                  <Alert
                    variant="warning"
                    className="px-3 py-2 text-xs"
                    description="Legacy path_param conditions never match at runtime. Change the source or remove this condition."
                  />
                )}

                {/* Row 1: Source and Operator */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label={`Condition ${number} Source`}
                    name={`conditionSource-${condition.id}`}
                    className="h-10 text-base sm:h-9 sm:text-sm"
                    value={condition.source}
                    disabled={disabled}
                    onChange={(event) =>
                      onConditionChange(condition.id, {
                        source: event.target.value as ConditionSource,
                      })
                    }
                  >
                    {isLegacyPathParam && (
                      <option value="path_param" disabled>
                        Path parameter (unsupported at runtime)
                      </option>
                    )}
                    {SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>

                  <Select
                    label={`Condition ${number} Operator`}
                    name={`conditionOperator-${condition.id}`}
                    className="h-10 text-base sm:h-9 sm:text-sm"
                    value={condition.operator}
                    disabled={disabled}
                    onChange={(event) =>
                      onConditionChange(condition.id, {
                        operator: event.target.value as ConditionDraftOperator,
                      })
                    }
                  >
                    {OPERATOR_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Row 2: Property and Value (plus Value Type for body conditions) */}
                {isEqualityOperator ? (
                  <div
                    className={
                      isBodyCondition
                        ? "grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)]"
                        : "grid gap-3 sm:grid-cols-2"
                    }
                  >
                    <Input
                      label={`Condition ${number} Property`}
                      name={`conditionProperty-${condition.id}`}
                      required
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      placeholder={
                        condition.source === "body"
                          ? "user.role"
                          : condition.source === "header"
                            ? "x-api-version"
                            : "role"
                      }
                      value={condition.property}
                      disabled={disabled}
                      aria-invalid={propertyInvalid || undefined}
                      aria-describedby={
                        propertyInvalid ? errorSummaryId : undefined
                      }
                      onChange={(event) =>
                        onConditionChange(condition.id, {
                          property: event.target.value,
                        })
                      }
                    />

                    {isBodyCondition && (
                      <Select
                        label={`Condition ${number} Value Type`}
                        name={`conditionValueType-${condition.id}`}
                        className="h-10 text-base sm:h-9 sm:text-sm"
                        value={condition.bodyValueType}
                        disabled={disabled}
                        onChange={(event) =>
                          onConditionChange(condition.id, {
                            bodyValueType: event.target
                              .value as BodyConditionValueType,
                          })
                        }
                      >
                        {BODY_VALUE_TYPE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    )}

                    {isBodyCondition && condition.bodyValueType === "boolean" ? (
                      <Select
                        label={`Condition ${number} Value`}
                        name={`conditionValue-${condition.id}`}
                        className="h-10 text-base sm:h-9 sm:text-sm"
                        value={condition.booleanValue}
                        disabled={disabled}
                        onChange={(event) =>
                          onConditionChange(condition.id, {
                            booleanValue: event.target.value as
                              | "true"
                              | "false",
                          })
                        }
                      >
                        <option value="true">true</option>
                        <option value="false">false</option>
                      </Select>
                    ) : isBodyCondition && condition.bodyValueType === "null" ? (
                      <div className="space-y-1.5">
                        <span className="block text-sm font-medium text-foreground">
                          Condition {number} Value
                        </span>
                        <p className="flex h-10 items-center border border-border bg-surface-inset px-3 font-mono text-xs text-muted-foreground sm:h-9">
                          JSON <code className="ml-1 text-foreground">null</code>
                        </p>
                      </div>
                    ) : (
                      <Input
                        label={`Condition ${number} Value`}
                        name={`conditionValue-${condition.id}`}
                        className="h-10 text-base sm:h-9 sm:text-sm"
                        type={
                          isBodyCondition &&
                          condition.bodyValueType === "number"
                            ? "number"
                            : "text"
                        }
                        placeholder={
                          isBodyCondition &&
                          condition.bodyValueType === "number"
                            ? "e.g. 42"
                            : "e.g. admin"
                        }
                        value={condition.value}
                        disabled={disabled}
                        aria-invalid={valueInvalid || undefined}
                        aria-describedby={
                          valueInvalid ? errorSummaryId : undefined
                        }
                        onChange={(event) =>
                          onConditionChange(condition.id, {
                            value: event.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Input
                      label={`Condition ${number} Property`}
                      name={`conditionProperty-${condition.id}`}
                      required
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      placeholder={
                        condition.source === "body"
                          ? "user.role"
                          : condition.source === "header"
                            ? "x-api-version"
                            : "role"
                      }
                      value={condition.property}
                      disabled={disabled}
                      aria-invalid={propertyInvalid || undefined}
                      aria-describedby={
                        propertyInvalid ? errorSummaryId : undefined
                      }
                      onChange={(event) =>
                        onConditionChange(condition.id, {
                          property: event.target.value,
                        })
                      }
                    />
                    <p className="type-technical-label">
                      This operator does not use a value.
                    </p>
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-10 px-3 sm:h-8"
          disabled={disabled || isAtMax}
          onClick={onAddCondition}
        >
          Add Condition
        </Button>
        <p className="type-technical-label">
          {conditions.length} of {MAX_CONDITIONS_COUNT} conditions
        </p>
      </div>
    </div>
  );
}
