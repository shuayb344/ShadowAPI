"use client";

import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { Check, ChevronDown } from "lucide-react";

import { MENU_SURFACE_CLASSES } from "./menuStyles";

export interface SelectProps
  extends Omit<
    SelectHTMLAttributes<HTMLSelectElement>,
    "children" | "onChange" | "value" | "defaultValue" | "multiple" | "size"
  > {
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  children?: ReactNode;
}

interface ParsedOption {
  value: string;
  label: string;
  disabled: boolean;
  groupLabel?: string;
}

interface ParsedGroup {
  label?: string;
  options: ParsedOption[];
}

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

function extractText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return extractText(props.children);
  }
  return "";
}

function parseSelectChildren(children: ReactNode): {
  groups: ParsedGroup[];
  flatOptions: ParsedOption[];
} {
  const groups: ParsedGroup[] = [];
  const flatOptions: ParsedOption[] = [];

  function pushOption(option: ParsedOption, groupLabel?: string) {
    flatOptions.push(option);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.label === groupLabel) {
      lastGroup.options.push(option);
    } else {
      groups.push({ label: groupLabel, options: [option] });
    }
  }

  function walk(node: ReactNode, groupLabel?: string, groupDisabled = false) {
    for (const child of Children.toArray(node)) {
      if (!isValidElement(child)) {
        continue;
      }

      if (child.type === Fragment) {
        const fragmentProps = child.props as { children?: ReactNode };
        walk(fragmentProps.children, groupLabel, groupDisabled);
        continue;
      }

      if (child.type === "optgroup") {
        const groupProps = child.props as {
          label?: string;
          disabled?: boolean;
          children?: ReactNode;
        };
        walk(
          groupProps.children,
          groupProps.label ?? "",
          Boolean(groupDisabled || groupProps.disabled),
        );
        continue;
      }

      if (child.type === "option") {
        const optionProps = child.props as {
          value?: string | number;
          disabled?: boolean;
          children?: ReactNode;
        };
        const label = extractText(optionProps.children).trim();
        const value =
          optionProps.value !== undefined ? String(optionProps.value) : label;
        pushOption(
          {
            value,
            label,
            disabled: Boolean(groupDisabled || optionProps.disabled),
            groupLabel,
          },
          groupLabel,
        );
      }
    }
  }

  walk(children);
  return { groups, flatOptions };
}

function findNextEnabledIndex(
  options: ParsedOption[],
  startIndex: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) {
    return -1;
  }
  for (let step = 1; step <= options.length; step++) {
    const idx =
      (startIndex + direction * step + options.length) % options.length;
    if (!options[idx]?.disabled) {
      return idx;
    }
  }
  return -1;
}

function findBoundaryEnabledIndex(
  options: ParsedOption[],
  fromEnd: boolean,
): number {
  if (fromEnd) {
    for (let i = options.length - 1; i >= 0; i--) {
      if (!options[i]?.disabled) {
        return i;
      }
    }
    return -1;
  }
  for (let i = 0; i < options.length; i++) {
    if (!options[i]?.disabled) {
      return i;
    }
  }
  return -1;
}

/**
 * Custom accessible ShadowAPI select dropdown preserving the native `<Select>`
 * public API, `<option>`/`<optgroup>` composition, keyboard navigation,
 * typeahead, and `<form>` integration via a synchronized hidden input.
 */
export function Select({
  id,
  name,
  label,
  description,
  error,
  placeholder,
  required,
  disabled,
  className,
  value,
  defaultValue,
  onChange,
  children,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const labelId = label ? `${selectId}-label` : undefined;
  const listboxId = `${selectId}-listbox`;
  const descriptionId = description ? `${selectId}-description` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;

  const describedBy =
    [descriptionId, errorId, ariaDescribedBy].filter(Boolean).join(" ") ||
    undefined;

  const isInvalid = ariaInvalid ?? (error ? true : undefined);

  const { groups, flatOptions } = useMemo(
    () => parseSelectChildren(children),
    [children],
  );

  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() => {
    if (defaultValue !== undefined) {
      return String(defaultValue);
    }
    if (placeholder !== undefined) {
      return "";
    }
    const firstEnabled = flatOptions.find((opt) => !opt.disabled);
    return firstEnabled?.value ?? "";
  });

  const currentValue = isControlled ? String(value) : uncontrolledValue;
  const selectedOption = flatOptions.find((opt) => opt.value === currentValue);
  const displayLabel =
    selectedOption?.label ??
    (placeholder !== undefined ? placeholder : currentValue);
  const isShowingPlaceholder = !selectedOption && placeholder !== undefined;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const commitValue = useCallback(
    (nextValue: string) => {
      if (!isControlled) {
        setUncontrolledValue(nextValue);
      }
      if (onChange && nextValue !== currentValue) {
        const syntheticTarget = {
          value: nextValue,
          name: name ?? "",
        } as unknown as HTMLSelectElement;
        const syntheticEvent = {
          target: syntheticTarget,
          currentTarget: syntheticTarget,
        } as ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
    },
    [currentValue, isControlled, name, onChange],
  );

  const openMenu = useCallback(
    (target: "selected" | "first" | "last" = "selected") => {
      if (disabled) {
        return;
      }
      let nextIndex = -1;
      if (target === "first") {
        nextIndex = findBoundaryEnabledIndex(flatOptions, false);
      } else if (target === "last") {
        nextIndex = findBoundaryEnabledIndex(flatOptions, true);
      } else {
        const selectedIdx = flatOptions.findIndex(
          (opt) => opt.value === currentValue && !opt.disabled,
        );
        nextIndex =
          selectedIdx >= 0
            ? selectedIdx
            : findBoundaryEnabledIndex(flatOptions, false);
      }
      setHighlightedIndex(nextIndex);
      setIsOpen(true);
    },
    [currentValue, disabled, flatOptions],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleOutsidePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (
        containerRef.current &&
        target &&
        !containerRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsidePointerDown);
    document.addEventListener("touchstart", handleOutsidePointerDown);

    return () => {
      document.removeEventListener("mousedown", handleOutsidePointerDown);
      document.removeEventListener("touchstart", handleOutsidePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listboxRef.current) {
      return;
    }
    const activeEl = listboxRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`,
    );
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    const typeaheadState = typeaheadRef.current;
    return () => {
      if (typeaheadState.timer !== null) {
        window.clearTimeout(typeaheadState.timer);
      }
    };
  }, []);

  function handleTypeahead(char: string) {
    const state = typeaheadRef.current;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
    }
    state.buffer += char.toLowerCase();
    state.timer = window.setTimeout(() => {
      state.buffer = "";
      state.timer = null;
    }, 500);

    const startIdx = isOpen
      ? Math.max(0, highlightedIndex)
      : Math.max(
          0,
          flatOptions.findIndex((opt) => opt.value === currentValue),
        );

    const matchIndex = (() => {
      const query = state.buffer;
      for (let offset = 0; offset < flatOptions.length; offset++) {
        const idx = (startIdx + (query.length === 1 ? offset + 1 : offset)) % flatOptions.length;
        const opt = flatOptions[idx];
        if (opt && !opt.disabled && opt.label.toLowerCase().startsWith(query)) {
          return idx;
        }
      }
      return -1;
    })();

    if (matchIndex >= 0) {
      if (isOpen) {
        setHighlightedIndex(matchIndex);
      } else {
        const matched = flatOptions[matchIndex];
        if (matched) {
          commitValue(matched.value);
        }
      }
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        openMenu("selected");
      } else {
        setHighlightedIndex((prev) =>
          findNextEnabledIndex(flatOptions, prev < 0 ? -1 : prev, 1),
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        openMenu("last");
      } else {
        setHighlightedIndex((prev) =>
          findNextEnabledIndex(
            flatOptions,
            prev < 0 ? flatOptions.length : prev,
            -1,
          ),
        );
      }
      return;
    }

    if (event.key === "Home") {
      if (isOpen) {
        event.preventDefault();
        setHighlightedIndex(findBoundaryEnabledIndex(flatOptions, false));
      }
      return;
    }

    if (event.key === "End") {
      if (isOpen) {
        event.preventDefault();
        setHighlightedIndex(findBoundaryEnabledIndex(flatOptions, true));
      }
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!isOpen) {
        openMenu("selected");
      } else {
        const chosen = flatOptions[highlightedIndex];
        if (chosen && !chosen.disabled) {
          commitValue(chosen.value);
        }
        setIsOpen(false);
        triggerRef.current?.focus();
      }
      return;
    }

    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (event.key === "Tab" && isOpen) {
      setIsOpen(false);
      return;
    }

    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      handleTypeahead(event.key);
    }
  }

  const activeOptionId =
    isOpen && highlightedIndex >= 0
      ? `${selectId}-option-${highlightedIndex}`
      : undefined;

  const computedAriaLabelledBy = ariaLabelledBy ?? labelId;

  let runningOptionIndex = 0;

  return (
    <div ref={containerRef} className="relative w-full space-y-1.5">
      {label && (
        <label
          id={labelId}
          htmlFor={selectId}
          className="block text-sm font-medium text-foreground"
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-1 text-error">
              *
            </span>
          )}
        </label>
      )}

      {name && (
        <input
          type="hidden"
          name={name}
          value={currentValue}
          disabled={disabled}
        />
      )}

      <div className="relative">
        <button
          ref={triggerRef}
          id={selectId}
          type="button"
          role="combobox"
          value={currentValue}
          data-value={currentValue}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabel ? undefined : computedAriaLabelledBy}
          aria-describedby={describedBy}
          aria-invalid={isInvalid}
          aria-required={required || undefined}
          onClick={() => {
            if (isOpen) {
              setIsOpen(false);
            } else {
              openMenu("selected");
            }
          }}
          onKeyDown={handleKeyDown}
          className={joinClasses(
            "flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-control border bg-surface px-3 text-left text-sm text-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-surface",
            error
              ? "border-error focus:border-error"
              : isOpen
                ? "border-primary"
                : "border-border hover:border-border-strong focus:border-primary disabled:hover:border-border",
            className,
          )}
        >
          <span
            className={joinClasses(
              "min-w-0 flex-1 truncate",
              isShowingPlaceholder && "text-muted-foreground",
            )}
          >
            {displayLabel}
          </span>
          <ChevronDown
            aria-hidden="true"
            focusable="false"
            className={joinClasses(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
              isOpen && "rotate-180",
            )}
            strokeWidth={1.75}
          />
        </button>

        {isOpen && (
          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            tabIndex={-1}
            aria-label={
              ariaLabel
                ? `${ariaLabel} options`
                : label
                  ? `${label} options`
                  : "Options"
            }
            className={`shadowapi-scrollbar absolute top-full right-0 left-0 z-50 mt-1.5 max-h-64 overflow-y-auto p-1 ${MENU_SURFACE_CLASSES}`}
          >
            {flatOptions.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-muted-foreground">
                No options available
              </div>
            ) : (
              groups.map((group, groupIdx) => {
                const groupHeadingId =
                  group.label !== undefined
                    ? `${selectId}-group-${groupIdx}`
                    : undefined;

                const renderedOptions = group.options.map((option) => {
                  const optionIndex = runningOptionIndex++;
                  const optionId = `${selectId}-option-${optionIndex}`;
                  const isSelected = option.value === currentValue;
                  const isHighlighted = optionIndex === highlightedIndex;

                  return (
                    <div
                      key={`${option.value}-${optionIndex}`}
                      id={optionId}
                      role="option"
                      data-option-index={optionIndex}
                      data-value={option.value}
                      aria-selected={isSelected}
                      aria-disabled={option.disabled || undefined}
                      onMouseEnter={() => {
                        if (!option.disabled) {
                          setHighlightedIndex(optionIndex);
                        }
                      }}
                      onClick={() => {
                        if (option.disabled) {
                          return;
                        }
                        commitValue(option.value);
                        setIsOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={joinClasses(
                        "flex min-h-[36px] w-full items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-xs transition-colors duration-150 motion-reduce:transition-none sm:min-h-[32px]",
                        option.disabled
                          ? "cursor-not-allowed text-muted-foreground opacity-50"
                          : "cursor-pointer",
                        !option.disabled && isSelected && "bg-surface-elevated font-semibold text-accent",
                        !option.disabled && !isSelected && "font-medium text-foreground",
                        !option.disabled && isHighlighted && "bg-surface-hover",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {option.label}
                      </span>
                      {isSelected && (
                        <Check
                          aria-hidden="true"
                          focusable="false"
                          className="h-3.5 w-3.5 shrink-0 text-primary"
                          strokeWidth={2}
                        />
                      )}
                    </div>
                  );
                });

                if (group.label !== undefined) {
                  return (
                    <div
                      key={`group-${groupIdx}`}
                      role="group"
                      aria-labelledby={groupHeadingId}
                      className={groupIdx > 0 ? "mt-1 border-t border-border pt-1" : undefined}
                    >
                      <div
                        id={groupHeadingId}
                        role="presentation"
                        className="type-technical-label px-2.5 py-1"
                      >
                        {group.label}
                      </div>
                      {renderedOptions}
                    </div>
                  );
                }

                return (
                  <Fragment key={`group-${groupIdx}`}>
                    {renderedOptions}
                  </Fragment>
                );
              })
            )}
          </div>
        )}
      </div>

      {description && (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
    </div>
  );
}
