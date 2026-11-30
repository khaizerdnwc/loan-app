"use client";

import {
  Children,
  type ComponentProps,
  type CSSProperties,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../lib/cn";
import { CONTROL, CONTROL_ARIA_DISABLED } from "./control";
import { Icon } from "./icon";

/** One choice, when the options are passed as data rather than `<option>` children. */
export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

/**
 * What `onChange` receives: shaped like a change event, so `(e) => set(e.target.value)` and
 * react-hook-form's `field.onChange` both read it unchanged.
 */
export interface SelectChangeEvent {
  type: "change";
  target: { name: string; value: string };
  currentTarget: { name: string; value: string };
}

export interface SelectProps {
  id?: string;
  /** Submits the value with a form through a hidden input of this name. */
  name?: string;
  /** The chosen value (controlled). */
  value?: string;
  /** The first value when uncontrolled; otherwise the first enabled option is chosen. */
  defaultValue?: string;
  onChange?: (event: SelectChangeEvent) => void;
  onBlur?: () => void;
  disabled?: boolean;
  required?: boolean;
  /** The choices as data; or pass `<option value disabled>` children, as on a native select. */
  options?: readonly SelectOption[];
  children?: ReactNode;
  /** Reaches the trigger (the focusable combobox), so a form can move focus to it. */
  ref?: Ref<HTMLDivElement>;
  "aria-label"?: string;
  /** Set by Field to its label's id, so the label names the combobox. */
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
}

interface Item {
  value: string;
  label: ReactNode;
  /** The label as plain text, for type-ahead. */
  text: string;
  disabled: boolean;
}

/** The plain text of a label (type-ahead matches on it). */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/** The `<option>` children (inside arrays and fragments) as items. */
function itemsFrom(children: ReactNode): Item[] {
  const items: Item[] = [];
  const visit = (nodes: ReactNode) =>
    Children.forEach(nodes, (child) => {
      if (!isValidElement<{ children?: ReactNode }>(child)) return;
      if (child.type === Fragment) {
        visit(child.props.children);
        return;
      }
      if (child.type !== "option") return;
      const props = child.props as ComponentProps<"option">;
      const text = textOf(props.children);
      items.push({
        value: props.value === undefined ? text : String(props.value),
        label: props.children,
        text,
        disabled: Boolean(props.disabled),
      });
    });
  visit(children);
  return items;
}

/** The index of the option an event happened in, or -1. */
function optionIndexAt(target: EventTarget): number {
  const option = target instanceof Element ? target.closest<HTMLElement>("[data-index]") : null;
  return option ? Number(option.dataset.index) : -1;
}

/** The tallest the open list grows before it scrolls (about seven options). */
const PANEL_MAX = 300;
/** The space between the trigger and the panel, and the panel and the window edge. */
const GAP = 6;
const EDGE = 8;
/** How long typed letters keep adding to one type-ahead search. */
const TYPEAHEAD_MS = 500;

interface Placement {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  up: boolean;
}

/*
 * The trigger is the Input's box exactly (control.ts: border, radius, height, padding, the one
 * gold 2px focus edge) with a chevron, so a closed Select and an Input line up. It is a
 * focusable element with role="combobox" rather than a <button>: Safari does not focus a
 * button on click, and the select-only combobox keeps focus on the trigger throughout.
 *
 * It shrinks like a native select: the root and the trigger take `min-w-0`, and the chosen
 * label (`w-0 flex-1 truncate`, so its text never sets the trigger's minimum width) ellipsizes
 * while the chevron (`shrink-0`) stays. A long label never pushes past the Select's box onto a
 * sibling, as it did in a two-column row of the walk-in dialog (R8a-fix2).
 */
const TRIGGER = cn(
  CONTROL,
  CONTROL_ARIA_DISABLED,
  "flex h-11 min-w-0 cursor-pointer items-center gap-2 text-left whitespace-nowrap select-none",
);

/*
 * The open list: a panel in the card's surface, radius, shadow and soft border. It is placed
 * with `position: fixed` from the trigger's box, so a dialog's or card's overflow never clips
 * it, flips above the trigger when there is not room below, and scrolls past PANEL_MAX.
 * globals.css fades it in (`[data-select-panel]`) only when reduced motion is not asked for.
 */
const PANEL =
  "fixed z-50 overflow-y-auto overscroll-contain rounded-card border border-line-soft " +
  "bg-surface p-1.5 shadow-card";

/*
 * Options are roomy rows. The active one (keyboard or pointer) carries a 2px gold-700 edge
 * drawn inside the row (5.2:1 on gold-050, 4.75:1 on gold-100, above the 3:1 non-text
 * minimum; a tint alone was 1.2:1) over a mist tint, or a deeper gold one when it is also the
 * chosen option. The chosen one is tinted gold-050, bold and carries a tick, so the choice is
 * never shown by colour alone.
 */
const OPTION =
  "flex cursor-pointer items-center gap-3 rounded-tab px-3 py-2.5 text-base text-ink-900";
const ACTIVE_EDGE = "ring-2 ring-inset ring-gold-700";

/**
 * The one select of the backoffice: a select-only combobox (WAI-ARIA APG) that looks and works
 * the same in every browser. The keyboard is the APG's: Enter, Space, Down, Up or Alt+Down
 * open; Up and Down move; Home, End, Page Up and Page Down jump; typing jumps to a matching
 * option; Enter or Space choose; Tab chooses and moves on; Escape closes without a change.
 */
export function Select({
  id,
  name,
  value,
  defaultValue,
  onChange,
  onBlur,
  disabled = false,
  required,
  options,
  children,
  ref,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: SelectProps) {
  const base = useId();
  const triggerId = id ?? `${base}-trigger`;
  const listboxId = `${base}-listbox`;
  const optionId = (i: number) => `${base}-option-${i}`;

  const items = useMemo<Item[]>(
    () =>
      options
        ? options.map((o) => ({
            value: o.value,
            label: o.label,
            text: textOf(o.label),
            disabled: Boolean(o.disabled),
          }))
        : itemsFrom(children),
    [options, children],
  );
  const firstEnabled = items.findIndex((i) => !i.disabled);

  const controlled = value !== undefined;
  const [inner, setInner] = useState<string>(
    () => defaultValue ?? items[firstEnabled]?.value ?? "",
  );
  const current = controlled ? value : inner;
  const selectedIndex = items.findIndex((i) => i.value === current);
  // Like a native select, an unmatched value shows the first option.
  const shown = items[selectedIndex] ?? items[0];

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<Placement | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const typed = useRef<{ text: string; timer: ReturnType<typeof setTimeout> | undefined }>({
    text: "",
    timer: undefined,
  });

  const setTrigger = useCallback(
    (node: HTMLDivElement | null) => {
      triggerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  /** The next enabled option from `from` in `step` direction, stopping at the ends. */
  const step = (from: number, by: number): number => {
    let i = from;
    let found = from;
    const dir = by > 0 ? 1 : -1;
    for (let moved = 0; moved < Math.abs(by); ) {
      i += dir;
      if (i < 0 || i >= items.length) break;
      if (!items[i]?.disabled) {
        found = i;
        moved++;
      }
    }
    return found;
  };
  const lastEnabled = (): number => {
    for (let i = items.length - 1; i >= 0; i--) if (!items[i]?.disabled) return i;
    return -1;
  };

  function choose(index: number) {
    const item = items[index];
    if (!item || item.disabled) return;
    if (item.value !== current) {
      if (!controlled) setInner(item.value);
      const target = { name: name ?? "", value: item.value };
      onChange?.({ type: "change", target, currentTarget: target });
    }
  }

  function openAt(index?: number) {
    if (disabled) return;
    const start =
      index ??
      (selectedIndex >= 0 && !items[selectedIndex]?.disabled ? selectedIndex : firstEnabled);
    setActive(start);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  /** Type-ahead: the next enabled option whose text starts with what was typed. */
  function search(char: string, from: number): number {
    const t = typed.current;
    clearTimeout(t.timer);
    t.text += char.toLowerCase();
    t.timer = setTimeout(() => {
      t.text = "";
    }, TYPEAHEAD_MS);
    // One letter typed again cycles through the options starting with it.
    const repeated = t.text.length > 1 && [...t.text].every((c) => c === t.text[0]);
    const needle = repeated ? (t.text[0] ?? "") : t.text;
    const startAt = t.text.length === 1 || repeated ? from + 1 : Math.max(from, 0);
    for (let k = 0; k < items.length; k++) {
      const i = (startAt + k + items.length) % items.length;
      const item = items[i];
      if (item && !item.disabled && item.text.trim().toLowerCase().startsWith(needle)) return i;
    }
    return -1;
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const { key } = e;
    const printable = key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    const typing = typed.current.text.length > 0;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        e.preventDefault();
        openAt();
      } else if (key === "Home" || key === "End") {
        e.preventDefault();
        openAt(key === "Home" ? firstEnabled : lastEnabled());
      } else if (printable) {
        e.preventDefault();
        const found = search(key, selectedIndex);
        openAt(found >= 0 ? found : undefined);
      }
      return;
    }
    switch (key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => step(a, 1));
        return;
      case "ArrowUp":
        e.preventDefault();
        if (e.altKey) {
          choose(active);
          close();
        } else {
          setActive((a) => step(a, -1));
        }
        return;
      case "Home":
        e.preventDefault();
        setActive(firstEnabled);
        return;
      case "End":
        e.preventDefault();
        setActive(lastEnabled());
        return;
      case "PageDown":
        e.preventDefault();
        setActive((a) => step(a, 10));
        return;
      case "PageUp":
        e.preventDefault();
        setActive((a) => step(a, -10));
        return;
      case "Escape":
        // Stop here: inside a dialog, Escape must close the list, not the dialog.
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      case "Tab":
        // APG: Tab chooses the active option and lets focus move on.
        choose(active);
        setOpen(false);
        return;
      case "Enter":
        e.preventDefault();
        choose(active);
        close();
        return;
      case " ":
        e.preventDefault();
        if (typing) {
          const found = search(key, active);
          if (found >= 0) setActive(found);
        } else {
          choose(active);
          close();
        }
        return;
      default:
        if (printable) {
          e.preventDefault();
          const found = search(key, active);
          if (found >= 0) setActive(found);
        }
    }
  }

  // Place the panel under the trigger, or above it when there is more room there.
  const position = useCallback(() => {
    const trigger = triggerRef.current;
    const list = listRef.current;
    if (!trigger || !list) return;
    const box = trigger.getBoundingClientRect();
    const natural = Math.min(list.scrollHeight, PANEL_MAX);
    const below = window.innerHeight - box.bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const up = below < natural && above > below;
    setPlace({
      left: box.left,
      width: box.width,
      maxHeight: Math.max(Math.min(PANEL_MAX, up ? above : below), 96),
      ...(up ? { bottom: window.innerHeight - box.top + GAP } : { top: box.bottom + GAP }),
      up,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    position();
    // A scroll of the page or of a container around the trigger moves the panel with it; once
    // the trigger has scrolled out of that container's view the list closes, as a native
    // select's does. The list's own scrolling is left alone.
    const onScroll = (e: Event) => {
      const trigger = triggerRef.current;
      if (!trigger || e.target === listRef.current) return;
      const scroller = e.target instanceof Element && e.target.contains(trigger) ? e.target : null;
      if (!(e.target instanceof Document) && !scroller) return;
      const box = trigger.getBoundingClientRect();
      const view = scroller
        ? scroller.getBoundingClientRect()
        : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
      const outOfView =
        box.bottom <= view.top ||
        box.top >= view.bottom ||
        box.right <= view.left ||
        box.left >= view.right;
      if (outOfView) setOpen(false);
      else position();
    };
    window.addEventListener("resize", position);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, position]);

  // Keep the active option in view as it moves. `place` is a dependency so this runs again once
  // the panel has its max height: on the first open the chosen option may sit past the cap.
  useLayoutEffect(() => {
    if (!open || active < 0 || !place) return;
    const node = document.getElementById(`${base}-option-${active}`);
    if (node && typeof node.scrollIntoView === "function")
      node.scrollIntoView({ block: "nearest" });
  }, [open, active, base, place]);

  // A press outside the trigger and the panel closes the list without a change.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => () => clearTimeout(typed.current.timer), []);

  // A click on the Field's label focuses the trigger without opening it, as a native select's
  // label does (the trigger is not a labelable element, so the browser will not do it).
  useEffect(() => {
    if (!ariaLabelledBy || disabled) return;
    const label = document.getElementById(ariaLabelledBy);
    if (!label) return;
    const onLabelClick = () => triggerRef.current?.focus();
    label.addEventListener("click", onLabelClick);
    return () => label.removeEventListener("click", onLabelClick);
  }, [ariaLabelledBy, disabled]);

  const panelStyle: CSSProperties | undefined = place
    ? {
        left: place.left,
        width: place.width,
        maxHeight: place.maxHeight,
        top: place.top,
        bottom: place.bottom,
      }
    : undefined;
  const placeholder = shown !== undefined && shown.value === "";

  return (
    <div className="relative w-full min-w-0" data-select-root="">
      <div
        ref={setTrigger}
        id={triggerId}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        className={TRIGGER}
        data-field=""
        data-select=""
        data-value={current}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={required ? true : undefined}
        aria-disabled={disabled ? true : undefined}
        onClick={() => {
          if (disabled) return;
          if (open) setOpen(false);
          else openAt();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
      >
        <span
          className={cn("w-0 min-w-0 flex-1 truncate", placeholder && !disabled && "text-mist-500")}
        >
          {shown?.label}
        </span>
        <Icon
          name="chevronDown"
          className={cn(
            "pointer-events-none size-4 shrink-0 text-mist-500 motion-safe:transition-transform",
            open && "rotate-180",
          )}
        />
      </div>
      {name !== undefined && (
        <input type="hidden" name={name} value={current} disabled={disabled} />
      )}
      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        // Unnamed on purpose: naming it after the label would make getByLabel("Applicant")
        // match two elements. The combobox names the control and owns it via aria-controls.
        hidden={!open}
        tabIndex={-1}
        className={PANEL}
        style={panelStyle}
        data-select-panel=""
        data-placement={place?.up ? "up" : "down"}
        // Keep focus on the trigger while the pointer works in the list (APG). Should the list
        // take focus anyway, the keyboard still works there.
        onMouseDown={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
        // The pointer is handled here for every option: the hovered one becomes active, a
        // click chooses it.
        onMouseMove={(e) => {
          const i = optionIndexAt(e.target);
          if (i >= 0 && !items[i]?.disabled && i !== active) setActive(i);
        }}
        onClick={(e) => {
          const i = optionIndexAt(e.target);
          if (i < 0 || items[i]?.disabled) return;
          choose(i);
          close();
        }}
      >
        {items.map((item, i) => {
          const selected = i === selectedIndex;
          const isActive = open && i === active;
          return (
            <div
              key={item.value}
              id={optionId(i)}
              role="option"
              // Never in the Tab order: the combobox keeps focus and points here through
              // aria-activedescendant (the listbox's mousedown keeps a click from focusing it).
              tabIndex={-1}
              aria-selected={selected}
              aria-disabled={item.disabled ? true : undefined}
              data-value={item.value}
              data-index={i}
              className={cn(
                OPTION,
                item.disabled && "cursor-not-allowed text-mist-500",
                selected && "font-bold",
                selected ? (isActive ? "bg-gold-100" : "bg-gold-050") : isActive && "bg-mist-100",
                isActive && ACTIVE_EDGE,
              )}
              data-active={isActive ? "" : undefined}
            >
              <span className="min-w-0 flex-1">{item.label}</span>
              {selected && <Icon name="tick" className="size-4 text-gold-700" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Field reads this to label a Select through aria-labelledby (its trigger is not labelable). */
Select.isSelect = true as const;
