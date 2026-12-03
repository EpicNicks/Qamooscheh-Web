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

  it("renders one icon button per reveal, in order, with its full label visible and a Show name", () => {
    const html = render([closest, textbook, informal]);
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/<svg/g)).toHaveLength(3);
    expect(html.indexOf("Closest answer")).toBeLessThan(html.indexOf("Textbook answer"));
    expect(html.indexOf("Textbook answer")).toBeLessThan(html.indexOf("Informal answer"));
    expect(html).toContain('aria-label="Show the closest answer"');
    expect(html).toContain('aria-label="Show the textbook answer"');
    expect(html).toContain('aria-label="Show the informal answer"');
    expect(html).toContain("<span>Textbook answer</span>");
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(3);
    expect(html).not.toContain("کتاب");
  });

  it("leaves the open closest answer to the feedback box, and says Hide", () => {
    const html = render([closest], ["closest"]);
    expect(html).toContain('aria-label="Hide the closest answer"');
    expect(html).not.toContain("کتاب");
  });
});

describe("AnswerFeedback's reveals", () => {
  const feedback = (correct: boolean, reveals: AnswerReveal[]) =>
    html(createElement(AnswerFeedback, { correct, note: null, answer: ["کتاب دارم", "من کتاب دارم"], reveals }));

  it("has no Reveal Answer? link after a wrong answer, only the Closest answer button, closed", () => {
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
