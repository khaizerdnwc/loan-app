/**
 * UX-12: the Select is one custom select-only combobox (WAI-ARIA APG) in every browser. These
 * tests drive it as a keyboard and pointer user would and check the ARIA it exposes.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { vi } from "vitest";
import { Field, Select, type SelectChangeEvent } from "../src";

const FRUIT = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry"];

function Fruit({
  onChange,
  disabledValue,
  defaultValue = "apple",
}: {
  onChange?: (e: SelectChangeEvent) => void;
  disabledValue?: string;
  defaultValue?: string;
}) {
  return (
    <>
      <Field label="Fruit" hint="Pick one">
        <Select defaultValue={defaultValue} onChange={onChange} name="fruit">
          {FRUIT.map((f) => (
            <option key={f} value={f.toLowerCase()} disabled={f.toLowerCase() === disabledValue}>
              {f}
            </option>
          ))}
        </Select>
      </Field>
      <button type="button">After</button>
    </>
  );
}

/** A controlled Select whose owner shows the value it holds. */
function Owner() {
  const [v, setV] = useState("");
  return (
    <>
      <Field label="Pick">
        <Select value={v} onChange={(e) => setV(e.target.value)}>
          <option value="">Choose one</option>
          <option value="x">Ex</option>
        </Select>
      </Field>
      <output>{v || "none"}</output>
    </>
  );
}

/** A screen's own wrapper around the Select, passing Field's props through. */
function ReasonSelect(props: { id?: string; "aria-labelledby"?: string }) {
  return (
    <Select {...props} value="a" onChange={() => {}}>
      <option value="a">A</option>
    </Select>
  );
}
ReasonSelect.isSelect = true;

const combo = () => screen.getByRole("combobox", { name: "Fruit" });
const listbox = () => screen.getByRole("listbox", { hidden: true });
const activeText = () => {
  const id = combo().getAttribute("aria-activedescendant");
  return id ? document.getElementById(id)?.textContent : null;
};

describe("Select: structure and ARIA", () => {
  it("is a combobox named by the Field label, controlling a hidden listbox until opened", () => {
    render(<Fruit />);
    const c = screen.getByLabelText("Fruit");
    expect(c).toBe(combo());
    expect(c).toHaveAttribute("aria-haspopup", "listbox");
    expect(c).toHaveAttribute("aria-expanded", "false");
    expect(c).toHaveAttribute("aria-controls", listbox().id);
    expect(c).not.toHaveAttribute("aria-activedescendant");
    expect(c).toHaveAccessibleDescription("Pick one");
    expect(c).toHaveTextContent("Apple");
    expect(listbox()).not.toBeVisible();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("opens on click: options with aria-selected, the chosen one ticked and bold", async () => {
    render(<Fruit defaultValue="banana" />);
    await userEvent.click(combo());
    expect(combo()).toHaveAttribute("aria-expanded", "true");
    expect(combo()).toHaveFocus();
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    // Only the combobox answers to the label (the listbox is not a second match).
    expect(screen.getAllByLabelText("Fruit")).toEqual([combo()]);
    expect(options.map((o) => o.textContent)).toEqual(FRUIT);
    const chosen = screen.getByRole("option", { name: "Banana" });
    expect(chosen).toHaveAttribute("aria-selected", "true");
    expect(chosen).toHaveAttribute("data-value", "banana");
    expect(chosen.className).toContain("font-bold");
    expect(chosen.querySelector('svg[data-icon="tick"]')).not.toBeNull();
    const other = screen.getByRole("option", { name: "Apple" });
    expect(other).toHaveAttribute("aria-selected", "false");
    expect(other.querySelector('svg[data-icon="tick"]')).toBeNull();
    // The active option starts on the chosen one.
    expect(activeText()).toBe("Banana");
  });

  it("a click on the Field label focuses the trigger without opening it, as a native select's does", async () => {
    render(<Fruit />);
    await userEvent.click(screen.getByText("Fruit"));
    expect(combo()).toHaveFocus();
    expect(combo()).toHaveAttribute("aria-expanded", "false");
  });

  it("a click on a disabled Select's label leaves focus where it was", async () => {
    render(
      <Field label="Fixed">
        <Select value="a" onChange={() => {}} disabled>
          <option value="a">A</option>
        </Select>
      </Field>,
    );
    await userEvent.click(screen.getByText("Fixed"));
    expect(screen.getByRole("combobox", { name: "Fixed" })).not.toHaveFocus();
  });

  it("carries the Field's error: aria-invalid and the error as its description", () => {
    render(
      <Field label="Reason" error="Choose a reason">
        <Select value="" onChange={() => {}} required>
          <option value="">Choose…</option>
          <option value="a">A</option>
        </Select>
      </Field>,
    );
    const c = screen.getByRole("combobox", { name: "Reason" });
    expect(c).toHaveAttribute("aria-invalid", "true");
    expect(c).toHaveAttribute("aria-required", "true");
    expect(c).toHaveAccessibleDescription("Choose a reason");
  });

  it("takes its options as data too", async () => {
    render(
      <Field label="Mode">
        <Select
          value="b"
          onChange={() => {}}
          options={[
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta", disabled: true },
          ]}
        />
      </Field>,
    );
    expect(screen.getByRole("combobox", { name: "Mode" })).toHaveTextContent("Beta");
    await userEvent.click(screen.getByRole("combobox", { name: "Mode" }));
    expect(screen.getByRole("option", { name: "Beta" })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("Select: keyboard (APG select-only combobox)", () => {
  it.each(["{Enter}", " ", "{ArrowDown}", "{Alt>}{ArrowDown}{/Alt}", "{ArrowUp}"])(
    "%s opens it",
    async (keys) => {
      render(<Fruit />);
      combo().focus();
      await userEvent.keyboard(keys);
      expect(combo()).toHaveAttribute("aria-expanded", "true");
      expect(activeText()).toBe("Apple");
    },
  );

  it("Up and Down move the active option (aria-activedescendant); Home and End jump", async () => {
    render(<Fruit />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{ArrowDown}");
    expect(activeText()).toBe("Apricot");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(activeText()).toBe("Blueberry");
    await userEvent.keyboard("{ArrowUp}");
    expect(activeText()).toBe("Banana");
    await userEvent.keyboard("{End}");
    expect(activeText()).toBe("Cherry");
    // Down at the end stays there.
    await userEvent.keyboard("{ArrowDown}");
    expect(activeText()).toBe("Cherry");
    await userEvent.keyboard("{Home}");
    expect(activeText()).toBe("Apple");
  });

  it("Enter and Space choose the active option and close", async () => {
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    expect(combo()).toHaveTextContent("Apricot");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: { name: "fruit", value: "apricot" } }),
    );
    await userEvent.keyboard("{ArrowDown}{ArrowDown} ");
    expect(combo()).toHaveTextContent("Banana");
    expect(combo()).toHaveFocus();
  });

  it("Escape closes without a change and keeps focus on the trigger", async () => {
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}{End}{Escape}");
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    expect(combo()).not.toHaveAttribute("aria-activedescendant");
    expect(combo()).toHaveTextContent("Apple");
    expect(combo()).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Escape on the open list goes no further (a dialog around it stays open)", async () => {
    const seen: { key: string; prevented: boolean }[] = [];
    const listen = (e: KeyboardEvent) => seen.push({ key: e.key, prevented: e.defaultPrevented });
    document.addEventListener("keydown", listen);
    try {
      render(<Fruit />);
      combo().focus();
      await userEvent.keyboard("{ArrowDown}{Escape}");
      expect(seen.some((s) => s.key === "Escape")).toBe(false);
      // Closed, Escape is the page's again.
      await userEvent.keyboard("{Escape}");
      expect(seen).toContainEqual({ key: "Escape", prevented: false });
    } finally {
      document.removeEventListener("keydown", listen);
    }
  });

  it("Tab chooses the active option and moves focus on (APG)", async () => {
    render(<Fruit />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}{End}");
    await userEvent.tab();
    expect(combo()).toHaveTextContent("Cherry");
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("type-ahead jumps to the next option starting with the typed text, with a short buffer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<Fruit />);
      combo().focus();
      // Typing while closed opens it on the match.
      await user.keyboard("b");
      expect(combo()).toHaveAttribute("aria-expanded", "true");
      expect(activeText()).toBe("Banana");
      // "bl" within the buffer matches Blueberry.
      await user.keyboard("l");
      expect(activeText()).toBe("Blueberry");
      act(() => {
        vi.advanceTimersByTime(600);
      });
      // After the pause a new search starts: "c".
      await user.keyboard("c");
      expect(activeText()).toBe("Cherry");
      act(() => {
        vi.advanceTimersByTime(600);
      });
      // The same letter again cycles through its options.
      await user.keyboard("a");
      expect(activeText()).toBe("Apple");
      await user.keyboard("a");
      expect(activeText()).toBe("Apricot");
      await user.keyboard("{Enter}");
      expect(combo()).toHaveTextContent("Apricot");
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips disabled options when moving and cannot choose them", async () => {
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} disabledValue="apricot" />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(activeText()).toBe("Banana");
    const disabled = screen.getByRole("option", { name: "Apricot" });
    expect(disabled).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(disabled);
    expect(onChange).not.toHaveBeenCalled();
    expect(combo()).toHaveTextContent("Apple");
  });

  it("a disabled Select cannot be focused by Tab or opened", async () => {
    render(
      <Field label="Fixed">
        <Select value="a" onChange={() => {}} disabled>
          <option value="a">A</option>
          <option value="b">B</option>
        </Select>
      </Field>,
    );
    const c = screen.getByRole("combobox", { name: "Fixed" });
    expect(c).toHaveAttribute("aria-disabled", "true");
    expect(c).toHaveAttribute("tabindex", "-1");
    await userEvent.click(c);
    expect(c).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Select: the active option is seen without colour (R8a round 2)", () => {
  const RING = ["ring-2", "ring-inset", "ring-gold-700"];
  const classes = (name: string) => screen.getByRole("option", { name }).className.split(/\s+/);

  it("only the active option carries the 2px gold edge, on top of its tint", async () => {
    render(<Fruit defaultValue="banana" />);
    combo().focus();
    await userEvent.keyboard("{ArrowDown}");
    // Active and chosen: deeper gold tint plus the edge.
    expect(classes("Banana")).toEqual(expect.arrayContaining([...RING, "bg-gold-100"]));
    for (const other of ["Apple", "Apricot", "Blueberry", "Cherry"]) {
      expect(classes(other).some((c) => c.startsWith("ring-"))).toBe(false);
    }
    await userEvent.keyboard("{ArrowDown}");
    // Active, not chosen: mist tint plus the edge; the chosen one keeps its tint, loses the edge.
    expect(classes("Blueberry")).toEqual(expect.arrayContaining([...RING, "bg-mist-100"]));
    expect(classes("Banana")).toContain("bg-gold-050");
    expect(classes("Banana").some((c) => c.startsWith("ring-"))).toBe(false);
  });
});

describe("Select: shrinks like a native select (R8a-fix2)", () => {
  it("the root and trigger take min-w-0; the label truncates and never sets the width; the chevron stays", () => {
    render(<Fruit />);
    const trigger = combo();
    const root = trigger.closest("[data-select-root]");
    expect(root?.className.split(/\s+/)).toEqual(expect.arrayContaining(["w-full", "min-w-0"]));
    expect(trigger.className.split(/\s+/)).toContain("min-w-0");
    const label = trigger.querySelector("span");
    expect(label?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["truncate", "min-w-0", "w-0", "flex-1"]),
    );
    expect(trigger.querySelector('svg[data-icon="chevronDown"]')?.getAttribute("class")).toContain(
      "shrink-0",
    );
  });
});

describe("Select: labelling through Field", () => {
  it("the label has no `for` (the trigger is not labelable) and names it through aria-labelledby", () => {
    render(<Fruit />);
    const label = screen.getByText("Fruit");
    expect(label.tagName).toBe("LABEL");
    expect(label).not.toHaveAttribute("for");
    expect(combo()).toHaveAttribute("aria-labelledby", label.id);
  });

  it("a component wrapping a Select is labelled the same way when it carries the flag", () => {
    render(
      <Field label="Wrapped">
        <ReasonSelect />
      </Field>,
    );
    expect(screen.getByRole("combobox", { name: "Wrapped" })).toBeInTheDocument();
    expect(screen.getByText("Wrapped")).not.toHaveAttribute("for");
  });

  it("an Input keeps its label's `for`", () => {
    render(
      <Field label="Amount">
        <input />
      </Field>,
    );
    expect(screen.getByText("Amount")).toHaveAttribute("for");
  });
});

describe("Select: scrolling", () => {
  it("on the first open, scrolls the chosen option into view once the panel has its height", async () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent ?? "");
    };
    try {
      render(<Fruit defaultValue="cherry" />);
      await userEvent.click(combo());
      expect(listbox().style.maxHeight).not.toBe("");
      expect(scrolled.at(-1)).toBe("Cherry");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("closes when the trigger scrolls out of its scroll container, and follows it otherwise", async () => {
    render(
      <div data-testid="scroller">
        <Fruit />
      </div>,
    );
    const scroller = screen.getByTestId("scroller");
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 100, width: 400, height: 300 }),
    );
    const c = combo();
    const at = vi.spyOn(c, "getBoundingClientRect");
    at.mockReturnValue(DOMRect.fromRect({ x: 10, y: 200, width: 300, height: 38 }));
    await userEvent.click(c);
    // Still inside the container's view: the panel follows the trigger.
    at.mockReturnValue(DOMRect.fromRect({ x: 10, y: 150, width: 300, height: 38 }));
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(c).toHaveAttribute("aria-expanded", "true");
    expect(listbox().style.top).toBe(`${150 + 38 + 6}px`);
    // Scrolled above the container's top edge: the list closes.
    at.mockReturnValue(DOMRect.fromRect({ x: 10, y: 40, width: 300, height: 38 }));
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(c).toHaveAttribute("aria-expanded", "false");
  });

  it("the list's own scrolling never closes it", async () => {
    render(<Fruit />);
    await userEvent.click(combo());
    act(() => {
      listbox().dispatchEvent(new Event("scroll"));
    });
    expect(combo()).toHaveAttribute("aria-expanded", "true");
  });
});

describe("Select: pointer", () => {
  it("click an option to choose it; the list closes and focus stays on the trigger", async () => {
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await userEvent.click(combo());
    await userEvent.click(screen.getByRole("option", { name: "Cherry" }));
    expect(combo()).toHaveTextContent("Cherry");
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    expect(combo()).toHaveFocus();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("a click on the trigger again, or outside, closes it without a change", async () => {
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await userEvent.click(combo());
    await userEvent.click(combo());
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(combo());
    await userEvent.click(document.body);
    expect(combo()).toHaveAttribute("aria-expanded", "false");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hovering an option makes it the active one", async () => {
    render(<Fruit />);
    await userEvent.click(combo());
    await userEvent.hover(screen.getByRole("option", { name: "Banana" }));
    expect(activeText()).toBe("Banana");
  });

  it("flips above the trigger when there is no room below", async () => {
    render(<Fruit />);
    const c = combo();
    vi.spyOn(c, "getBoundingClientRect").mockReturnValue({
      top: 700,
      bottom: 738,
      left: 20,
      right: 320,
      width: 300,
      height: 38,
      x: 20,
      y: 700,
      toJSON: () => ({}),
    });
    const list = listbox();
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 400 });
    await userEvent.click(c);
    expect(list).toHaveAttribute("data-placement", "up");
    expect(list.style.bottom).not.toBe("");
    expect(list.style.width).toBe("300px");
  });
});

describe("Select: forms", () => {
  it("submits its value through a hidden input of its name", async () => {
    let submitted: string | null = null;
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitted = new FormData(e.currentTarget).get("fruit") as string;
        }}
      >
        <Fruit />
        <button type="submit">Save</button>
      </form>,
    );
    await userEvent.click(combo());
    await userEvent.click(screen.getByRole("option", { name: "Banana" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(submitted).toBe("banana");
  });

  it("a controlled Select shows what its owner holds and reports changes", async () => {
    render(<Owner />);
    const c = screen.getByRole("combobox", { name: "Pick" });
    expect(c).toHaveTextContent("Choose one");
    expect(c).toHaveAttribute("data-value", "");
    await userEvent.click(c);
    await userEvent.click(screen.getByRole("option", { name: "Ex" }));
    expect(screen.getByRole("status")).toHaveTextContent("x");
    expect(c).toHaveAttribute("data-value", "x");
  });

  it("passes a ref to the trigger, so a form can focus it on an error", () => {
    let node: HTMLDivElement | null = null;
    render(
      <Field label="Ref">
        <Select
          ref={(el) => {
            node = el;
          }}
          value="a"
          onChange={() => {}}
        >
          <option value="a">A</option>
        </Select>
      </Field>,
    );
    expect(node).toBe(screen.getByRole("combobox", { name: "Ref" }));
  });
});
