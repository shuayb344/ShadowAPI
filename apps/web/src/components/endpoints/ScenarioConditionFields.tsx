"use client";

import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import {
  MAX_CONDITIONS_COUNT,
  type AllowedConditionSource,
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
  onAddCondition: () => void;
  onRemoveCondition: (conditionId: number) => void;
  onConditionChange: (
    conditionId: number,
    patch: ConditionDraftPatch,
  ) => void;
}

const SOURCE_OPTIONS: Array<{
  value: AllowedConditionSource;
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
  onAddCondition,
  onRemoveCondition,
  onConditionChange,
}: ScenarioConditionFieldsProps) {
  const isAtMax = conditions.length >= MAX_CONDITIONS_COUNT;
  const canRemove = conditions.length > 1;

  return (
    <div className="space-y-4 border border-border bg-surface-elevated p-4">
      <div className="space-y-1">
        <h3 className="font-mono text-xs font-medium uppercase tracking-wider text-foreground">
          Matching Conditions
        </h3>
        <p className="text-xs text-muted-foreground">
          All conditions are evaluated using strict AND semantics: a request
          must match every condition before this scenario applies. You can add
          up to {MAX_CONDITIONS_COUNT} conditions.
        </p>
      </div>

      <div className="space-y-3">
        {conditions.map((condition, index) => {
          const number = index + 1;
          const isEqualityOperator =
            condition.operator === "equals" ||
            condition.operator === "not_equals";
          const isBodyCondition = condition.source === "body";

          return (
            <div
              key={condition.id}
              role="group"
              aria-label={`Condition ${number}`}
              className="space-y-3 border border-border bg-surface p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Condition {number}
                </h4>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-8"
                  disabled={disabled || !canRemove}
                  aria-label={`Remove Condition ${number}`}
                  onClick={() => onRemoveCondition(condition.id)}
                >
                  Remove
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label={`Condition ${number} Source`}
                  name={`conditionSource-${condition.id}`}
                  value={condition.source}
                  disabled={disabled}
                  onChange={(event) =>
                    onConditionChange(condition.id, {
                      source: event.target.value as AllowedConditionSource,
                    })
                  }
                >
                  {SOURCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>

                <Select
                  label={`Condition ${number} Operator`}
                  name={`conditionOperator-${condition.id}`}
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

              <Input
                label={`Condition ${number} Property`}
                name={`conditionProperty-${condition.id}`}
                required
                placeholder={
                  condition.source === "body"
                    ? "user.role"
                    : condition.source === "header"
                      ? "x-api-version"
                      : "role"
                }
                value={condition.property}
                disabled={disabled}
                onChange={(event) =>
                  onConditionChange(condition.id, {
                    property: event.target.value,
                  })
                }
              />

              {isEqualityOperator ? (
                <div className="space-y-3">
                  {isBodyCondition && (
                    <Select
                      label={`Condition ${number} Value Type`}
                      name={`conditionValueType-${condition.id}`}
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
                      value={condition.booleanValue}
                      disabled={disabled}
                      onChange={(event) =>
                        onConditionChange(condition.id, {
                          booleanValue: event.target.value as "true" | "false",
                        })
                      }
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </Select>
                  ) : isBodyCondition && condition.bodyValueType === "null" ? (
                    <p className="border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
                      Condition value will be sent as JSON{" "}
                      <code className="text-foreground">null</code>.
                    </p>
                  ) : (
                    <Input
                      label={`Condition ${number} Value`}
                      name={`conditionValue-${condition.id}`}
                      type={
                        isBodyCondition && condition.bodyValueType === "number"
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
                      onChange={(event) =>
                        onConditionChange(condition.id, {
                          value: event.target.value,
                        })
                      }
                    />
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  This operator does not use a value.
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-9 sm:h-8"
          disabled={disabled || isAtMax}
          onClick={onAddCondition}
        >
          Add Condition
        </Button>
        <p className="text-[11px] text-muted-foreground">
          {conditions.length} of {MAX_CONDITIONS_COUNT} conditions
        </p>
      </div>
    </div>
  );
}
