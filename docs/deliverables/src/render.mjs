// Renders the submission PDFs from their HTML source with the Playwright Chromium the
// backoffice e2e tests already install. No new dependency.
//
//   node docs/deliverables/src/render.mjs
//
// One source, two PDFs: technical-documentation.pdf (the required upload, within the
// mechanics' page and diagram limits) drops everything marked data-deck-only;
// presentation-deck.pdf (the optional deck, used on Demo Day) drops everything marked
// data-submission-only instead: it shows the pyramid alone, then the full agent workflow,
// then the lesson loop on its own page.
//
// It also checks each PDF: slide count, content that spills outside its slide, and the
// AI Evidence word limit (500 words, text outside the diagram, Program Mechanics 3a).

import { statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const require = createRequire(join(repo, "apps/backoffice/package.json"));
const { chromium } = require("@playwright/test");

const decks = [
  {
    src: "technical-documentation.html",
    out: "technical-documentation.pdf",
    slides: 8,
    deckOnly: false,
  },
  { src: "technical-documentation.html", out: "presentation-deck.pdf", slides: 11, deckOnly: true },
];

const browser = await chromium.launch();
let failed = false;
for (const deck of decks) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`file://${join(here, deck.src)}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  // The submission drops deck-only parts; the deck drops submission-only parts.
  const drop = deck.deckOnly ? "[data-submission-only]" : "[data-deck-only]";
  await page.evaluate(
    (sel) =>
      document.querySelectorAll(sel).forEach((n) => {
        n.remove();
      }),
    drop,
  );

  const report = await page.evaluate(() => {
    const slides = [...document.querySelectorAll(".slide")];
    const spills = [];
    slides.forEach((slide, i) => {
      const box = slide.getBoundingClientRect();
      for (const el of slide.querySelectorAll("*")) {
        if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.bottom > box.bottom + 0.5 || r.right > box.right + 0.5) {
          spills.push(
            `slide ${i + 1}: <${el.tagName.toLowerCase()} class="${el.className?.baseVal ?? el.className}"> "${(el.textContent || "").trim().slice(0, 40)}"`,
          );
        }
      }
      // Text clipped inside a fixed-height box.
      for (const el of slide.querySelectorAll(".card, .body, .cols")) {
        if (el.scrollHeight > el.clientHeight + 1) {
          spills.push(
            `slide ${i + 1}: overflow inside <${el.tagName.toLowerCase()} class="${el.className}">`,
          );
        }
      }
    });
    const ai = [...document.querySelectorAll("[data-ai-evidence]")]
      .map((s) => {
        const c = s.cloneNode(true);
        c.querySelectorAll("svg, .foot, .label").forEach((n) => {
          n.remove();
        });
        return c.textContent;
      })
      .join(" ");
    const words = ai.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    return { count: slides.length, spills, aiWords: words, hasAi: ai.trim().length > 0 };
  });

  const out = join(repo, "docs/deliverables", deck.out);
  await page.pdf({
    path: out,
    width: "13.333in",
    height: "7.5in",
    printBackground: true,
    preferCSSPageSize: true,
  });
  const mb = (statSync(out).size / 1024 / 1024).toFixed(2);

  console.info(`${deck.out}: ${report.count} slides, ${mb} MB`);
  if (report.count !== deck.slides) {
    console.info(`  ✗ expected ${deck.slides} slides`);
    failed = true;
  }
  if (report.hasAi) {
    const ok = report.aiWords <= 500;
    console.info(
      `  ${ok ? "✓" : "✗"} AI Evidence: ${report.aiWords} words (limit 500, diagram excluded)`,
    );
    if (!ok) failed = true;
  }
  if (report.spills.length) {
    failed = true;
    console.info("  ✗ content outside its slide:");
    for (const s of report.spills) console.info(`    ${s}`);
  } else {
    console.info("  ✓ nothing spills outside its slide");
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
