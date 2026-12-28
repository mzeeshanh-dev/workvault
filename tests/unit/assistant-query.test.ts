import { describe, it, expect } from "vitest";
import { resolveDateRange } from "@/lib/time/date-range";
import { topicTerms, understandQuery } from "@/modules/assistant/query-understanding";

const TODAY = "2026-12-29"; // a Tuesday
const between = (q: string, today = TODAY) => {
  const r = resolveDateRange(q, today);
  return r && [r.from, r.to];
};

describe("resolveDateRange", () => {
  it.each([
    ["what did I work on today", "2026-12-29", "2026-12-29"],
    ["what did I work on yesterday", "2026-12-28", "2026-12-28"],
    ["what did i worked on this week", "2026-12-28", "2026-12-29"],
    ["What did I work on last week?", "2026-12-21", "2026-12-27"],
    ["pichle hafte maine kya kaam kiya", "2026-12-21", "2026-12-27"],
    ["this month", "2026-12-01", "2026-12-29"],
    ["last month", "2026-11-01", "2026-11-30"],
    ["last 7 days", "2026-12-23", "2026-12-29"],
    ["what did I implement in the last 30 days?", "2026-11-30", "2026-12-29"],
    ["since monday", "2026-12-28", "2026-12-29"],
    ["between 1 Dec and 15 Dec", "2026-12-01", "2026-12-15"],
    ["what happened on 12 March", "2026-03-12", "2026-03-12"],
    ["work in November", "2026-11-01", "2026-11-30"],
    ["earlier this year", "2026-01-01", "2026-12-29"],
  ])("%s", (q, from, to) => expect(between(q)).toEqual([from, to]));

  it("handles Sunday, month and year boundaries", () => {
    expect(between("this week", "2027-01-03")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(between("last week", "2027-01-04")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(between("last month", "2027-01-15")).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("marks a vague period as assumed and leaves period-free questions alone", () => {
    expect(resolveDateRange("what progress did I make recently", TODAY)).toMatchObject({ from: "2026-12-23", assumed: true });
    expect(resolveDateRange("what did i work any progress?", TODAY)).toBeNull();
    expect(resolveDateRange("may I see the auth work", TODAY)).toBeNull();
  });
});

describe("understandQuery", () => {
  it("never searches for words about asking or time", () => {
    for (const q of ["What did I work on last week?", "what did i work any progress?", "what did i worked on this week"]) expect(topicTerms(q)).toEqual([]);
    expect(topicTerms("did I fix the groq credential rotation")).toContain("groq");
  });

  it("reuses the previous period only when the question points back to it", () => {
    const previous = { intent: "activity" as const, from: "2026-12-21", to: "2026-12-27", label: "last week" };
    expect(understandQuery("which of those is still incomplete?", TODAY, [], previous)).toMatchObject({ followUp: true, intent: "open_items", range: { from: "2026-12-21" } });
    expect(understandQuery("why did we choose MongoDB?", TODAY, [], previous)).toMatchObject({ followUp: false, intent: "decisions", range: null });
  });

  it("recognises a project named in the question", () => {
    expect(understandQuery("what did I do in Greenbot last week", TODAY, ["Greenbot", "Crop"]).projectName).toBe("Greenbot");
  });
});
