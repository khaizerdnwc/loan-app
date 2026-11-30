import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import {
  Avatar,
  Button,
  Checkbox,
  ConfirmDialog,
  Field,
  FormGrid,
  FormStack,
  GRADE_FILL,
  GradeTile,
  ICON_NAMES,
  Icon,
  Input,
  initials,
  OutcomePill,
  SegmentedFilter,
  Select,
  StageBar,
  StagePill,
  Table,
  Textarea,
} from "../src";

describe("Button", () => {
  it("is disabled and says so while busy, so a double click cannot send twice", async () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Approve
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("Working…");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

/** A screen that opens a dialog from a button and unmounts it on cancel. */
function FocusHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open it</Button>
      {open && (
        <ConfirmDialog
          open
          title="Sure?"
          description="x"
          confirmLabel="Yes"
          onConfirm={() => {}}
          onCancel={() => setOpen(false)}
        />
      )}
    </>
  );
}

describe("ConfirmDialog", () => {
  it("disables its confirm button with the reason linked to it while confirmDisabled is set", async () => {
    const onConfirm = vi.fn();
    const props = {
      open: true,
      title: "Add?",
      description: "x",
      confirmLabel: "Add",
      onConfirm,
      onCancel: () => {},
    };
    const { rerender } = render(<ConfirmDialog {...props} confirmDisabled="Find them first." />);
    const add = screen.getByRole("button", { name: "Add", hidden: true });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription("Find them first.");
    rerender(<ConfirmDialog {...props} confirmDisabled={null} />);
    expect(screen.getByRole("button", { name: "Add", hidden: true })).toBeEnabled();
    expect(screen.queryByText("Find them first.")).not.toBeInTheDocument();
  });

  it("ignores Escape while a request is in flight, and closes on it otherwise", () => {
    const onCancel = vi.fn();
    const props = {
      open: true,
      title: "Approve?",
      description: "x",
      confirmLabel: "Approve",
      onConfirm: () => {},
      onCancel,
    };
    const { rerender, container } = render(<ConfirmDialog {...props} busy />);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onCancel).not.toHaveBeenCalled();
    rerender(<ConfirmDialog {...props} busy={false} />);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the button that opened it when it unmounts", async () => {
    // jsdom has no showModal: stand in for the browser, which moves focus into the dialog.
    const proto = HTMLDialogElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, "showModal");
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
      this.tabIndex = -1;
      this.focus();
    });
    Object.defineProperty(proto, "showModal", { configurable: true, value: showModal });
    render(<FocusHarness />);
    const opener = screen.getByRole("button", { name: "Open it" });
    await userEvent.click(opener);
    screen.getByRole("button", { name: "Cancel" }).focus();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(showModal).toHaveBeenCalled();
    expect(opener).toHaveFocus();
    if (original) Object.defineProperty(proto, "showModal", original);
    else Reflect.deleteProperty(proto, "showModal");
  });

  it("states what will happen, shows an inline error, and confirms or cancels", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Approve ₱120,000 over 36 months?"
        description="The counter-offer goes to the borrower."
        confirmLabel="Approve"
        error="This amount is above your approval authority."
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("The counter-offer goes to the borrower.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("above your approval authority");
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders nothing inside while closed", () => {
    render(
      <ConfirmDialog
        open={false}
        title="Hidden"
        description="x"
        confirmLabel="Go"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
  });
});

describe("Field", () => {
  it("links the label, the hint and the error to the input", () => {
    render(
      <Field label="Amount" hint="₱20,000 to ₱500,000" error="Amount is below the minimum">
        <input />
      </Field>,
    );
    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Amount is below the minimum");
  });
});

describe("form controls", () => {
  it("Input, Select and Textarea share one look; inputs and selects share one height", () => {
    render(
      <>
        <Field label="Amount">
          <Input defaultValue="1" />
        </Field>
        <Field label="Reason">
          <Select defaultValue="a">
            <option value="a">A</option>
          </Select>
        </Field>
        <Field label="Note" error="Too short">
          <Textarea defaultValue="x" />
        </Field>
      </>,
    );
    const input = screen.getByLabelText("Amount");
    const select = screen.getByLabelText("Reason");
    const textarea = screen.getByLabelText("Note");
    for (const el of [input, select, textarea]) {
      for (const cls of [
        "rounded-btn",
        "border-line-strong",
        "bg-surface",
        "text-base",
        "px-3.5",
      ]) {
        expect(el.className).toContain(cls);
      }
    }
    expect(input.className).toContain("h-11");
    expect(select.className).toContain("h-11");
    expect(textarea.className).toContain("min-h-24");
    // R7: focus is one solid gold-700 edge (the border plus a 1px inset ring of the same
    // colour), never the offset outline ring that read as a double border; each control is
    // marked data-field so globals.css drops the app's global outline for it.
    for (const el of [input, select, textarea]) {
      const classes = el.className.split(/\s+/);
      expect(classes).toEqual(
        expect.arrayContaining([
          "focus:outline-none",
          "focus-visible:outline-none",
          "focus:border-gold-700",
          "focus:ring-1",
          "focus:ring-inset",
          "focus:ring-gold-700",
        ]),
      );
      expect(classes.some((c) => /outline-offset|outline-2|outline-gold/.test(c))).toBe(false);
      expect(el).toHaveAttribute("data-field");
    }
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveAccessibleDescription("Too short");
  });

  it("Select's trigger is the Input's box exactly, with its own chevron in place of the native arrow", () => {
    render(
      <>
        <Field label="Amount">
          <Input defaultValue="1" />
        </Field>
        <Field label="Reason">
          <Select defaultValue="b" onChange={() => {}}>
            <option value="a">A</option>
            <option value="b">B</option>
          </Select>
        </Field>
      </>,
    );
    const input = screen.getByLabelText("Amount");
    const select = screen.getByLabelText("Reason");
    // R8a: a custom select-only combobox, named by the Field's label.
    expect(screen.getByRole("combobox", { name: "Reason" })).toBe(select);
    expect(select).toHaveAttribute("data-value", "b");
    expect(select).toHaveTextContent("B");
    // Every class of the Input's box is on the trigger, except h-11 which the Select sets
    // itself (the same height); it only adds its layout, the aria-disabled look and the cursor.
    const inputClasses = input.className.split(/\s+/);
    const selectClasses = select.className.split(/\s+/);
    expect(inputClasses.filter((c) => !selectClasses.includes(c))).toEqual([]);
    const extra = selectClasses.filter((c) => !inputClasses.includes(c));
    expect(
      extra.every((c) =>
        /^(aria-disabled:|flex$|items-center$|gap-2$|cursor-pointer$|text-left$|whitespace-nowrap$|select-none$|min-w-0$)/.test(
          c,
        ),
      ),
    ).toBe(true);
    expect(select).toHaveAttribute("data-select");
    const chevron = select.querySelector('svg[data-icon="chevronDown"]');
    expect(chevron).not.toBeNull();
    expect(chevron).toHaveAttribute("aria-hidden", "true");
    expect(chevron?.getAttribute("class")).toContain("pointer-events-none");
  });

  it("passes a ref through, so focus can be moved to a control", () => {
    let node: HTMLInputElement | null = null;
    render(
      <Field label="Password">
        <Input
          ref={(el) => {
            node = el;
          }}
          type="password"
        />
      </Field>,
    );
    expect(node).toBe(screen.getByLabelText("Password"));
  });

  it("lays fields out with one gap: side by side in a grid, stacked in a stack", () => {
    const { container } = render(
      <FormStack>
        <FormGrid>
          <span>a</span>
          <span>b</span>
        </FormGrid>
      </FormStack>,
    );
    const stack = container.firstElementChild as HTMLElement;
    const grid = stack.firstElementChild as HTMLElement;
    expect(stack.className).toContain("gap-4");
    expect(grid.className).toContain("gap-4");
    expect(grid.className).toContain("sm:grid-cols-2");
  });
});

describe("status presentation", () => {
  it("uses one wording per stage and outcome", () => {
    render(
      <>
        <StagePill status="PENDING_CHECKER" />
        <OutcomePill outcome="REFER" />
        <OutcomePill outcome={null} />
        <GradeTile grade="C" />
      </>,
    );
    expect(screen.getByText("Awaiting checker")).toBeInTheDocument();
    expect(screen.getByText("Refer")).toBeInTheDocument();
    expect(screen.getByText("Not decided")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Grade C" })).toBeInTheDocument();
  });

  it("marks the current stage, and hides review steps for an auto-decided case", () => {
    const { rerender } = render(<StageBar status="APPROVAL" wasReferred />);
    expect(screen.getByText("Approval")).toHaveAttribute("aria-current", "step");
    rerender(<StageBar status="BOOKING" wasReferred={false} />);
    expect(screen.queryByText("Review")).not.toBeInTheDocument();
    expect(screen.getByText("Booking")).toHaveAttribute("aria-current", "step");
  });

  it.each([
    ["WITHDRAWN", "Withdrawn"],
    ["EXPIRED", "Expired"],
  ] as const)("names the closed status %s in its neutral pill", (status, label) => {
    render(<StagePill status={status} />);
    const pill = screen.getByText(label);
    expect(pill.className).toContain("bg-mist-100");
    expect(pill.className).not.toContain("bg-bad-100");
  });

  it("shows a withdrawn or expired case stopped at the stage it closed from", () => {
    const { rerender } = render(<StageBar status="WITHDRAWN" wasReferred closedFrom="APPROVAL" />);
    const stopped = screen.getByText("Withdrawn");
    expect(stopped).toHaveAttribute("aria-current", "step");
    expect(stopped).toHaveAttribute("data-state", "stopped");
    expect(stopped.className).not.toContain("bg-bad-050");
    expect(screen.queryByText("Approval")).not.toBeInTheDocument();
    expect(screen.getByText("Review")).toHaveAttribute("data-state", "done");
    expect(screen.getByText("Offer")).toHaveAttribute("data-state", "todo");

    rerender(<StageBar status="EXPIRED" wasReferred={false} closedFrom="OFFER" />);
    expect(screen.getByText("Expired")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Decision")).toHaveAttribute("data-state", "done");
    expect(screen.getByText("Booking")).toHaveAttribute("data-state", "todo");

    rerender(<StageBar status="EXPIRED" wasReferred={false} closedFrom={null} />);
    expect(screen.getByText("Expired")).toHaveAttribute("aria-current", "step");
    expect(screen.queryByText("Submitted")).not.toBeInTheDocument();
  });
});

describe("Table", () => {
  it("shows the empty state when there are no rows", () => {
    render(
      <Table caption="Cases" columns={[]} rows={[]} rowKey={() => ""} empty="Queue is clear" />,
    );
    expect(screen.getByText("Queue is clear")).toBeInTheDocument();
  });
});

describe("icons, avatars and grade tiles (prototype look)", () => {
  it.each(ICON_NAMES)(
    "the %s icon is a decorative 24px line drawing in the text colour",
    (name) => {
      const { container } = render(<Icon name={name} />);
      const svg = container.querySelector("svg");
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
      expect(svg).toHaveAttribute("stroke", "currentColor");
      expect(svg).toHaveAttribute("stroke-width", "1.8");
      expect(svg?.querySelectorAll("path").length).toBeGreaterThan(0);
    },
  );

  it.each([
    ["Joel Reyes", "JR"],
    ["Maria Clara Santos", "MC"],
    ["  leo  ", "L"],
    ["Rina", "R"],
  ])("initials of %j are %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it("the avatar shows the initials and is hidden from screen readers", () => {
    const { container } = render(<Avatar name="Paolo Tan" />);
    const avatar = container.firstElementChild;
    expect(avatar).toHaveTextContent("PT");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(avatar?.className).toMatch(/bg-lav/);
    // A circle (R7), not the prototype's rounded square.
    expect(avatar).toHaveClass("rounded-full");
    expect(avatar).not.toHaveClass("rounded-tile");
  });

  it.each([
    ["A", "bg-grade-a"],
    ["B", "bg-grade-b"],
    ["C", "bg-grade-c"],
    ["D", "bg-grade-d"],
    ["E", "bg-grade-e"],
  ] as const)("grade %s is a solid %s tile with a white letter", (grade, fill) => {
    render(<GradeTile grade={grade} />);
    const tile = screen.getByRole("img", { name: `Grade ${grade}` });
    expect(tile).toHaveTextContent(grade);
    expect(tile).toHaveClass(fill, "text-white", "rounded-tile");
  });

  it("every grade has a different fill, and a missing grade is a neutral tile", () => {
    expect(new Set(Object.values(GRADE_FILL)).size).toBe(5);
    render(<GradeTile grade={null} />);
    expect(screen.getByRole("img", { name: "No grade" })).toHaveTextContent("—");
  });
});

function Filter({ onChange }: { onChange: (v: string) => void }) {
  const [value, setValue] = useState("ALL");
  return (
    <SegmentedFilter
      label="Filter by stage"
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
      options={[
        { value: "ALL", label: "All", count: 4 },
        { value: "REVIEW", label: "In review", count: 3 },
      ]}
    />
  );
}

describe("the segmented stage filter", () => {
  it("is a named group of toggle buttons; the chosen one is pressed", async () => {
    const onChange = vi.fn();
    render(<Filter onChange={onChange} />);
    const group = screen.getByRole("group", { name: "Filter by stage" });
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    const all = screen.getByRole("button", { name: /^All\s*4$/ });
    const review = screen.getByRole("button", { name: /^In review\s*3$/ });
    expect(group).toContainElement(review);
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(review).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(review);
    expect(onChange).toHaveBeenCalledWith("REVIEW");
    expect(review).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveAttribute("aria-pressed", "false");
  });

  describe("the sliding indicator (R8b, UX-14)", () => {
    // jsdom lays nothing out: give each button a width from its text and an offset from its
    // place in the track, as a browser would.
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.tagName === "BUTTON" ? 10 * (this.textContent ?? "").length : 0;
      });
      vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        let x = 6;
        let prev = this.previousElementSibling;
        while (prev) {
          if (prev.tagName === "BUTTON") x += 10 * (prev.textContent ?? "").length + 4;
          prev = prev.previousElementSibling;
        }
        return this.tagName === "BUTTON" ? x : 0;
      });
    });
    afterEach(() => vi.restoreAllMocks());

    const indicator = (container: HTMLElement) =>
      container.querySelector<HTMLElement>("[data-segment-indicator]");

    it("sits under the chosen button and moves to the next choice by transform and width", async () => {
      const { container } = render(<Filter onChange={() => {}} />);
      const pill = indicator(container);
      expect(pill).not.toBeNull();
      expect(pill).toHaveAttribute("aria-hidden", "true");
      expect(pill?.className).toMatch(/bg-ink-800/);
      // "All4": 4 characters, the first button.
      expect(pill?.style.transform).toBe("translateX(6px)");
      expect(pill?.style.width).toBe("40px");
      // Once measured, the chosen button lets the indicator show through: white text, no fill.
      const all = screen.getByRole("button", { name: /^All\s*4$/ });
      expect(all.className).toMatch(/text-white/);
      expect(all.className).not.toMatch(/bg-ink-800/);

      await userEvent.click(screen.getByRole("button", { name: /^In review\s*3$/ }));
      // "In review3" (10 characters) after "All4" (40px) and the 4px gap.
      expect(pill?.style.transform).toBe("translateX(50px)");
      expect(pill?.style.width).toBe("100px");
      // The same element moved: it slides rather than being redrawn in place.
      expect(indicator(container)).toBe(pill);
    });

    it("slides over 200ms ease-out, with no transition under prefers-reduced-motion", () => {
      const { container } = render(<Filter onChange={() => {}} />);
      const pill = indicator(container) as HTMLElement;
      expect(pill.className).toMatch(/transition-\[transform,width\]/);
      expect(pill.className).toMatch(/duration-200/);
      expect(pill.className).toMatch(/ease-out/);
      expect(pill.className).toMatch(/motion-reduce:transition-none/);
      // The chosen label turns white in the second half of the slide (delayed, then quick);
      // the others carry no delay, so their hover tint is immediate. All of them stop
      // animating under reduced motion.
      const chosen = screen.getByRole("button", { pressed: true });
      expect(chosen.className).toMatch(/delay-100/);
      for (const b of screen.getAllByRole("button")) {
        expect(b.className).toMatch(/duration-100/);
        expect(b.className).toMatch(/motion-reduce:transition-none/);
        if (b !== chosen) expect(b.className).not.toMatch(/delay-/);
      }
    });

    it("layers the hover tint under the dark indicator and the labels above both (R9)", () => {
      const { container } = render(<Filter onChange={() => {}} />);
      const track = screen.getByRole("group", { name: "Filter by stage" });
      // The track is its own stacking context, so the z-indexes below order only its parts.
      expect(track.className).toMatch(/(^|\s)isolate(\s|$)/);
      const pill = indicator(container) as HTMLElement;
      expect(pill.className).toMatch(/(^|\s)z-\[1\](\s|$)/);
      // The indicator comes before the buttons in the DOM, under them in reading order.
      expect(track.querySelector("button")?.compareDocumentPosition(pill)).toBe(
        Node.DOCUMENT_POSITION_PRECEDING,
      );
      const chosen = screen.getByRole("button", { pressed: true });
      const other = screen.getByRole("button", { pressed: false });
      for (const b of [chosen, other]) {
        // The button itself sets no z-index (it would lift its tint over the indicator) until
        // it has keyboard focus, when it rises above the indicator so its ring is never covered.
        expect(b.className).not.toMatch(/(^|\s)z-\[/);
        expect(b.className).toMatch(/focus-visible:z-\[3\]/);
        // The label (and its count) is one layer above the indicator.
        const label = b.querySelector("[data-segment-label]") as HTMLElement;
        expect(label.className).toMatch(/(^|\s)relative(\s|$)/);
        expect(label.className).toMatch(/(^|\s)z-\[2\](\s|$)/);
        expect(label).toHaveTextContent(b.textContent ?? "");
      }
      // The unchosen option's tint is a pseudo layer at z-0, under the indicator; the button
      // never takes a hover fill of its own.
      expect(other.className).toMatch(/hover:before:bg-surface/);
      expect(other.className).toMatch(/before:z-0/);
      expect(other.className).toMatch(/motion-reduce:before:transition-none/);
      expect(other.className).not.toMatch(/(^|\s)hover:bg-/);
      // The chosen option carries no hover background class at all: nothing paints over its fill.
      expect(chosen.className).not.toMatch(/hover:(before:)?bg-/);
      expect(chosen.className).not.toMatch(/before:/);
      expect(chosen.className).toMatch(/text-white/);
    });
  });
});

describe("Checkbox", () => {
  it("is labelled by its sentence and marks itself invalid only when told to", () => {
    const { rerender } = render(
      <Checkbox label="The applicant consents to a credit bureau check" />,
    );
    const box = screen.getByLabelText("The applicant consents to a credit bureau check");
    expect(box).toHaveAttribute("type", "checkbox");
    expect(box).not.toHaveAttribute("aria-invalid");
    rerender(<Checkbox label="The applicant consents to a credit bureau check" invalid />);
    expect(screen.getByLabelText(/credit bureau check/)).toHaveAttribute("aria-invalid", "true");
  });
});
