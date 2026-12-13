import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerReveals } from "./AnswerReveals";
import { AnswerFeedback } from "./AnswerFeedback";
import type { AnswerReveal, AnswerRevealKind } from "../../domain/answerReveals";

const closest: AnswerReveal = { kind: "closest", label: "Closest answer", index: 1, text: "کتاب دارم" };
const textbook: AnswerReveal = { kind: "textbook", label: "Textbook answer", index: 0, text: "من کتاب دارم" };
const informal: AnswerReveal = { kind: "informal", label: "Informal answer", index: 2, text: "یه کتاب دارم" };

/** Static markup only: an opened textbook/informal answer's hover-hinted text needs the whole app around it, so those panels aren't rendered here. */
const html = (element: ReactElement) => renderToStaticMarkup(element);

const render = (reveals: AnswerReveal[], open: AnswerRevealKind[] = []) =>
  html(createElement(AnswerReveals, { reveals, open: new Set(open), onToggle: () => {} }));

describe("AnswerReveals", () => {
  it("renders nothing at all with no reveals (unclassified content after a right answer)", () => {
    expect(render([])).toBe("");
  });

  it("renders one full-width accordion per reveal, in order, closed, with its full label visible and a Show name", () => {
    const html = render([closest, textbook, informal]);
    expect(html.match(/<button/g)).toHaveLength(3);
    // Each header: the reveal's icon and the chevron.
    expect(html.match(/<svg/g)).toHaveLength(6);
    expect(html.indexOf("Closest answer")).toBeLessThan(html.indexOf("Textbook answer"));
    expect(html.indexOf("Textbook answer")).toBeLessThan(html.indexOf("Informal answer"));
    expect(html).toContain('aria-label="Show the closest answer"');
    expect(html).toContain('aria-label="Show the textbook answer"');
    expect(html).toContain('aria-label="Show the informal answer"');
    expect(html).toContain(">Textbook answer</span>");
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(3);
    expect(html.match(/data-open="false"/g)).toHaveLength(3);
    expect(html).not.toContain("کتاب");
  });

  it("opens the closest answer inside its own card, and says Hide", () => {
    const html = renderToStaticMarkup(
      createElement(AnswerReveals, { reveals: [closest], open: new Set(["closest"] as AnswerRevealKind[]), onToggle: () => {}, closestBody: createElement("p", null, "the closest body") }),
    );
    expect(html).toContain('aria-label="Hide the closest answer"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-open="true"');
    expect(html).toContain("the closest body");
  });

  it("puts a play button beside each reveal that has a recording, and none beside one without", () => {
    const html = renderToStaticMarkup(
      createElement(AnswerReveals, {
        reveals: [textbook, informal],
        open: new Set<AnswerRevealKind>(),
        onToggle: () => {},
        playerFor: (reveal) => (reveal.kind === "textbook" ? { status: "idle", play: () => {} } : null),
      }),
    );
    expect(html.match(/aria-label="Play audio"/g)).toHaveLength(1);
    expect(html.indexOf("Play audio")).toBeGreaterThan(html.indexOf("Textbook answer"));
    expect(html.indexOf("Play audio")).toBeLessThan(html.indexOf("Informal answer"));
  });
});

describe("AnswerFeedback's reveals", () => {
  const feedback = (correct: boolean, reveals: AnswerReveal[]) =>
    html(createElement(AnswerFeedback, { correct, note: null, answer: ["کتاب دارم", "من کتاب دارم"], reveals }));

  it("has no Reveal Answer? link after a wrong answer, only the Closest answer accordion, closed", () => {
    const html = feedback(false, [closest]);
    expect(html).not.toContain("Reveal Answer");
    expect(html).toContain("Not quite.");
    expect(html).toContain('aria-label="Show the closest answer"');
    expect(html).not.toContain("Also accepted");
  });

  it("shows no buttons after a right answer to unclassified content", () => {
    expect(feedback(true, [])).not.toContain("<button");
  });
});

describe("AnswerFeedback's play button", () => {
  const audio = { status: "idle" as const, play: () => {}, playSlow: () => {} };
  const feedback = (correct: boolean, reveals: AnswerReveal[]) =>
    html(createElement(AnswerFeedback, { correct, note: null, answer: ["کتاب دارم"], reveals, answerAudio: audio }));

  it("sits on the Closest answer card after a wrong answer, not beside Not quite.", () => {
    const html = feedback(false, [closest]);
    expect(html.match(/aria-label="Play audio"/g)).toHaveLength(1);
    expect(html.indexOf("Play audio")).toBeGreaterThan(html.indexOf("Closest answer"));
  });

  it("stays beside Correct! after a right answer", () => {
    const html = feedback(true, [textbook]);
    expect(html.match(/aria-label="Play audio"/g)).toHaveLength(1);
    expect(html.indexOf("Play audio")).toBeLessThan(html.indexOf("Textbook answer"));
  });
});
