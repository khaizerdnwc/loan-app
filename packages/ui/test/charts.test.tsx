/**
 * UX-1: the shared parts on the ADR 0024 look render from token classes only.
 * UX-2: each chart part has a text equivalent naming every figure it draws.
 */
import { render, screen, within } from "@testing-library/react";
import {
  Button,
  Card,
  DonutChart,
  Field,
  Input,
  MiniBars,
  Pill,
  SegmentedFilter,
  Select,
  StatCard,
  Table,
  Textarea,
} from "../src";

/** Hex, functional colour notations and every CSS named colour a hand could type. */
const RAW = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i;
const NAMED = new Set(
  (
    "black white red green blue yellow orange purple pink brown gray grey gold silver navy teal " +
    "maroon olive lime aqua cyan magenta fuchsia indigo violet crimson coral salmon tomato khaki " +
    "beige ivory tan whitesmoke gainsboro lightgray lightgrey darkgray darkgrey dimgray slategray"
  ).split(" "),
);
const NOT_COLOURS = new Set(["none", "currentcolor", "transparent", "inherit"]);

/** Every raw colour found on the rendered tree: classes, inline styles, SVG paint attributes. */
function rawColours(root: HTMLElement): string[] {
  const found: string[] = [];
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    const cls = el.getAttribute("class") ?? "";
    if (RAW.test(cls)) found.push(`class: ${cls}`);
    for (const m of cls.matchAll(/\[([a-z]+)\]/gi)) {
      if (NAMED.has((m[1] ?? "").toLowerCase())) found.push(`class: ${cls}`);
    }
    const style = el.getAttribute("style") ?? "";
    if (RAW.test(style)) found.push(`style: ${style}`);
    for (const attr of ["fill", "stroke", "stop-color", "color"]) {
      const v = el.getAttribute(attr)?.trim().toLowerCase();
      if (!v || NOT_COLOURS.has(v) || v.startsWith("url(")) continue;
      if (RAW.test(v) || NAMED.has(v)) found.push(`${attr}="${v}"`);
    }
  }
  return found;
}

describe("UX-1: shared parts render from tokens only", () => {
  it("the detector itself catches hex, functions and named colours on SVG paint", () => {
    const { container } = render(
      <svg aria-hidden="true">
        <circle fill="red" />
        <rect stroke="#fff" />
        <path className="fill-[white]" />
      </svg>,
    );
    expect(rawColours(container)).toHaveLength(3);
  });

  it("Card, StatCard (with its icon tile), Table, fields, SegmentedFilter, Button and Pill carry token classes and no raw colour", () => {
    const { container } = render(
      <>
        <Card title="Queue" aside="Today">
          <p>Body</p>
        </Card>
        <StatCard label="My queue" value="12" icon="inbox" note="Referred to you" />
        <Table
          caption="Cases"
          columns={[{ key: "n", header: "Name", render: (r: { id: string }) => r.id }]}
          rows={[{ id: "APP-1" }]}
          rowKey={(r) => r.id}
          empty="None"
        />
        <Field label="Amount">
          <Input defaultValue="1" />
        </Field>
        <Field label="Reason">
          <Select defaultValue="a">
            <option value="a">A</option>
          </Select>
        </Field>
        <Field label="Note">
          <Textarea defaultValue="x" />
        </Field>
        <SegmentedFilter
          label="Scope"
          value="open"
          options={[
            { value: "open", label: "Open", count: 3 },
            { value: "all", label: "All", count: 9 },
          ]}
          onChange={() => {}}
        />
        <Button variant="primary">Go</Button>
        <Pill tone="ok">Disbursed</Pill>
      </>,
    );
    expect(rawColours(container)).toEqual([]);

    const card = screen.getByRole("heading", { level: 2, name: "Queue" }).closest("section");
    expect(card?.className).toMatch(/rounded-card/);
    expect(card?.className).toMatch(/bg-surface/);
    expect(card?.className).toMatch(/shadow-card/);

    const tile = container.querySelector("[data-stat-icon='inbox']");
    expect(tile).not.toBeNull();
    expect(tile?.className).toMatch(/bg-gold-050/);
    expect(tile?.className).toMatch(/text-gold-700/);
    expect(tile?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    expect(container.querySelector("[data-header-band]")?.className).toMatch(/bg-canvas/);

    const chosen = screen.getByRole("button", { name: /Open/ });
    expect(chosen).toHaveAttribute("aria-pressed", "true");
    // jsdom lays nothing out, so the sliding indicator is never measured: the chosen button
    // carries the dark fill itself (the unmeasured fallback; components.test covers the slide).
    expect(container.querySelector("[data-segment-indicator]")).toBeNull();
    expect(chosen.className).toMatch(/bg-ink-800/);
    expect(chosen.className).toMatch(/text-white/);
  });

  it("a StatCard without an icon has no tile", () => {
    const { container } = render(<StatCard label="Past SLA" value="0" />);
    expect(container.querySelector("[data-stat-icon]")).toBeNull();
    expect(screen.getByText("Past SLA")).toBeInTheDocument();
  });

  it("a long StatCard figure shrinks one type step so it stays inside the card (R6)", () => {
    // jsdom cannot measure overflow: assert the class choice.
    const { rerender } = render(<StatCard label="Approved" value="4" />);
    const figure = () => screen.getByText(/^(4|60\.0%|₱.*|Not computed)$/);
    expect(figure()).toHaveClass("text-stat");
    expect(figure()).not.toHaveClass("text-lg");
    rerender(<StatCard label="Rate" value="60.0%" />);
    expect(figure()).toHaveClass("text-stat");
    // A peso amount (six and seven digits) and words are set at text-lg.
    for (const value of ["₱390,000.00", "₱1,234,567.00", "Not computed"]) {
      rerender(<StatCard label="Disbursed amount" value={value} icon="book" />);
      expect(figure()).toHaveClass("text-lg");
      expect(figure()).not.toHaveClass("text-stat");
      // The text column may shrink inside the flex row (min-w-0), and takes the rest of it.
      expect(figure().parentElement).toHaveClass("min-w-0", "flex-1");
    }
  });

  it("chart labels wrap at word boundaries only, and the donut legend never gets a zero-width column (R6)", () => {
    const { container } = render(
      <>
        <DonutChart
          label="Decisions by outcome"
          data={[
            { label: "Auto-approve", value: 3, tone: "ok" },
            { label: "Refer", value: 2, tone: "gold" },
          ]}
        />
        <MiniBars
          label="Applications by stage reached"
          data={[
            { label: "Submitted", value: 5 },
            { label: "Approved", value: 4 },
          ]}
        />
      </>,
    );
    // The legend keeps a 12rem minimum beside the ring; the wrapping figure puts it below.
    const legend = container.querySelector('[data-chart="donut"] figcaption');
    expect(legend).toHaveClass("min-w-48");
    expect(legend).not.toHaveClass("min-w-0");
    expect(container.querySelector('[data-chart="donut"]')).toHaveClass("flex-wrap");
    for (const name of ["Auto-approve", "Refer", "Submitted", "Approved"]) {
      const label = screen.getByText(name);
      expect(label.className).not.toMatch(/break-all|break-words|wrap-anywhere|wrap-break-word/);
    }
    // A bar label forced to break on a phone-width card is hyphenated, not overlapped.
    for (const name of ["Submitted", "Approved"]) {
      expect(screen.getByText(name)).toHaveClass("hyphens-auto");
    }
  });

  it("charts paint with token classes, never raw or named colours", () => {
    const { container } = render(
      <>
        <DonutChart
          label="Decisions by outcome"
          data={[
            { label: "Auto-approve", value: 6, tone: "ok" },
            { label: "Refer", value: 3, tone: "gold" },
            { label: "Auto-decline", value: 1, tone: "bad" },
          ]}
          centre={{ value: "10", label: "Decisions" }}
        />
        <MiniBars
          label="Funnel"
          data={[
            { label: "Started", value: 10 },
            { label: "Submitted", value: 8 },
          ]}
        />
        <DonutChart label="Zero" data={[{ label: "A", value: 0 }]} />
      </>,
    );
    expect(rawColours(container)).toEqual([]);
    for (const shape of Array.from(
      container.querySelectorAll("circle[data-slice], circle[data-track]"),
    )) {
      expect(shape.getAttribute("class")).toMatch(/^stroke-(ink|gold|ok|bad|info|mist)-\d+$/);
    }
    for (const bar of Array.from(container.querySelectorAll("rect[data-bar]"))) {
      expect(bar.getAttribute("class")).toMatch(/^fill-(ink|gold|ok|bad|info|mist)-\d+$/);
    }
  });

  it("never uses gold-500 as a series tone (2.8:1 on white, under the 3:1 non-text minimum)", () => {
    const { container } = render(
      <DonutChart label="Gold" data={[{ label: "A", value: 1, tone: "gold" }]} />,
    );
    expect(container.innerHTML).not.toMatch(/gold-500/);
    expect(container.innerHTML).toMatch(/stroke-gold-600/);
  });
});

describe("UX-2: charts have a text equivalent", () => {
  it("DonutChart: the SVG is hidden, the legend names every slice with its figure and share", () => {
    const { container } = render(
      <DonutChart
        label="Decisions by outcome"
        data={[
          { label: "Auto-approve", value: 1250, tone: "ok" },
          { label: "Refer", value: 500, tone: "gold" },
          { label: "Auto-decline", value: 250, tone: "bad" },
        ]}
        centre={{ value: "2,000", label: "Decisions" }}
      />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    const list = screen.getByRole("list", { name: "Decisions by outcome" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Decisions: 2,000",
      "Auto-approve: 1,250, 62.5%",
      "Refer: 500, 25.0%",
      "Auto-decline: 250, 12.5%",
    ]);
    expect(container.querySelectorAll("circle[data-slice]")).toHaveLength(3);
  });

  it("DonutChart prints a caller's formatted rate as given", () => {
    render(
      <DonutChart
        label="Decisions by outcome"
        data={[
          { label: "Auto-approve", value: 3, display: "75.0%" },
          { label: "Refer", value: 1, display: "25.0%" },
        ]}
        showShare={false}
      />,
    );
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Auto-approve: 75.0%",
      "Refer: 25.0%",
    ]);
  });

  it("DonutChart: an amount series is sized and labelled by the API's share, never by the counts", () => {
    const { container } = render(
      <DonutChart
        label="Disbursed by channel"
        data={[
          // Counts 1 : 3, amounts 3 : 1. The ring follows the API's share (the amounts); the
          // figure is the API's amount; the share printed is the API's string.
          { label: "Branch", value: 1, display: "₱300,000.00", share: "0.7500" },
          { label: "File intake", value: 3, display: "₱100,000.00", share: "0.2500" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Branch: ₱300,000.00, 75.0%",
      "File intake: ₱100,000.00, 25.0%",
    ]);
    const lengths = Array.from(container.querySelectorAll("circle[data-slice]")).map((c) =>
      Number((c.getAttribute("stroke-dasharray") ?? "").split(" ")[0]),
    );
    const circumference = 2 * Math.PI * 40;
    // Each slice's drawn length is its share of the ring less the 1.6 gap between slices.
    expect(lengths).toHaveLength(2);
    expect(lengths[0]).toBeCloseTo(0.75 * circumference - 1.6, 5);
    expect(lengths[1]).toBeCloseTo(0.25 * circumference - 1.6, 5);
    // Sized by the counts, Branch would be the smaller slice.
    expect(lengths[0] ?? 0).toBeGreaterThan(lengths[1] ?? 0);
  });

  it("DonutChart with showShare={false} prints figures only", () => {
    render(
      <DonutChart
        label="Disbursed"
        data={[{ label: "Personal loan", value: 3, display: "₱450,000.00" }]}
        showShare={false}
      />,
    );
    expect(screen.getByRole("listitem").textContent).toBe("Personal loan: ₱450,000.00");
  });

  it("draws a negative or NaN value as zero, and keeps duplicate labels apart", () => {
    const { container } = render(
      <>
        <DonutChart
          label="Odd data"
          data={[
            { label: "Good", value: 4 },
            { label: "Negative", value: -3 },
            { label: "Missing", value: Number.NaN },
            { label: "Good", value: 4 },
          ]}
        />
        <MiniBars
          label="Odd bars"
          data={[
            { label: "A", value: 2 },
            { label: "B", value: -5 },
            { label: "C", value: Number.NaN },
          ]}
        />
      </>,
    );
    // Only the two positive slices are drawn; each is half the ring.
    expect(container.querySelectorAll("circle[data-slice]")).toHaveLength(2);
    const donut = within(screen.getByRole("list", { name: "Odd data" }));
    expect(donut.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Good: 4, 50.0%",
      "Negative: -3, 0.0%",
      "Missing: —, 0.0%",
      "Good: 4, 50.0%",
    ]);
    const heights = Array.from(container.querySelectorAll("rect[data-bar]")).map((r) =>
      r.getAttribute("height"),
    );
    expect(heights).toEqual(["56", "0", "0"]);
  });

  it("DonutChart with a single slice draws one whole ring", () => {
    const { container } = render(
      <DonutChart
        label="One"
        data={[
          { label: "Refer", value: 4 },
          { label: "Auto-decline", value: 0 },
        ]}
      />,
    );
    const slices = container.querySelectorAll("circle[data-slice]");
    expect(slices).toHaveLength(1);
    const [dash, rest] = (slices[0]?.getAttribute("stroke-dasharray") ?? "").split(" ").map(Number);
    expect(rest).toBeCloseTo(0);
    expect(dash).toBeGreaterThan(0);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Refer: 4, 100.0%",
      "Auto-decline: 0, 0.0%",
    ]);
  });

  it("DonutChart with every value zero draws an empty track and says so", () => {
    const { container } = render(
      <DonutChart
        label="Decisions"
        data={[
          { label: "Auto-approve", value: 0 },
          { label: "Refer", value: 0 },
        ]}
      />,
    );
    expect(container.querySelector("circle[data-track]")).not.toBeNull();
    expect(container.querySelectorAll("circle[data-slice]")).toHaveLength(0);
    expect(screen.getByText("Nothing to chart: every figure is zero.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Auto-approve: 0, 0.0%",
      "Refer: 0, 0.0%",
    ]);
  });

  it("DonutChart with no data shows the empty state and draws nothing", () => {
    const { container } = render(
      <DonutChart label="Decisions" data={[]} empty="No decisions yet" />,
    );
    expect(screen.getByText("No decisions yet")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("MiniBars: the SVG is hidden and the list reads each label with its figure", () => {
    const { container } = render(
      <MiniBars
        label="Origination funnel"
        data={[
          { label: "Started", value: 1200 },
          { label: "Submitted", value: 900 },
          { label: "Approved", value: 0 },
        ]}
      />,
    );
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    const list = screen.getByRole("list", { name: "Origination funnel" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Started: 1,200", "Submitted: 900", "Approved: 0"]);
    const heights = Array.from(container.querySelectorAll("rect[data-bar]")).map((r) =>
      Number(r.getAttribute("height")),
    );
    expect(heights[0]).toBeGreaterThan(heights[1] ?? 0);
    expect(heights[2]).toBe(0);
  });

  it("MiniBars with a single datum draws one full-height bar", () => {
    const { container } = render(<MiniBars label="One" data={[{ label: "Started", value: 3 }]} />);
    const bars = container.querySelectorAll("rect[data-bar]");
    expect(bars).toHaveLength(1);
    expect(Number(bars[0]?.getAttribute("height"))).toBe(56);
    expect(screen.getByRole("listitem")).toHaveTextContent("Started: 3");
  });

  it("MiniBars with every value zero draws no bar and says so", () => {
    const { container } = render(
      <MiniBars
        label="Funnel"
        data={[
          { label: "Started", value: 0 },
          { label: "Submitted", value: 0 },
        ]}
      />,
    );
    for (const bar of Array.from(container.querySelectorAll("rect[data-bar]"))) {
      expect(bar).toHaveAttribute("height", "0");
    }
    expect(screen.getByText("Nothing to chart: every figure is zero.")).toBeInTheDocument();
  });

  it("MiniBars with no data shows the empty state", () => {
    const { container } = render(<MiniBars label="Funnel" data={[]} />);
    expect(screen.getByText("No data for this period")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });
});
