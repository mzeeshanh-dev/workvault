/**
 * Regression for the reported conversation: "today" is Tuesday 29 December 2026 in Asia/Karachi
 * and the only entry is from that day, saved without AI structuring. The model is MOCKED.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { setupTestDatabase } from "../helpers/db";
import { FakeCall, FakeGroq, completion } from "../helpers/fake-groq";
import { KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq } from "../helpers/fixtures";
import { POST as ask } from "@/app/api/v1/assistant/ask/route";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import type { ChatMessage } from "@/lib/api/types";

setupTestDatabase("assistant_periods");

let prompts: FakeCall[] = [];

beforeEach(() => {
  // Only the clock is faked; MongoDB and timers behave normally.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T09:00:00+05:00"));
  prompts = [];
  installFakeGroq(new FakeGroq()).onChat(KEYS.A, (call) => {
    if (call.body?.max_completion_tokens === 1) return completion("OK");
    prompts.push(call);
    return completion("You completed the MVP [S1].");
  });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup() {
  const account = await createAccount({ timezone: "Asia/Karachi" });
  await addGroqKey(account, KEYS.A);
  const projectId = await createProjectFor(account, "Interview Prep");
  await ProgressEntry.create({
    workspaceId: account.workspaceId,
    projectId,
    createdBy: account.userId,
    originalInput: "I have just completed the MVP with features like groq apis, resume and jd and other stuffs.",
    workDate: "2026-12-29",
    timezone: "Asia/Karachi",
    occurredAt: new Date(),
    enrichment: { status: "failed", attempts: 1 },
  });
  return account;
}

async function askQ(a: Awaited<ReturnType<typeof setup>>, question: string, conversationId?: string) {
  const res = await a.client.call(ask, "POST", "/api/v1/assistant/ask", { question, projectIds: [], conversationId });
  return res.json?.data as { conversationId: string; message: ChatMessage };
}

const lastPrompt = () => ({ system: prompts.at(-1)?.body?.messages?.[0].content ?? "", user: prompts.at(-1)?.body?.messages?.at(-1)?.content ?? "" });

describe("Questions about a period", () => {
  it.each(["what did i worked on this week", "what did i work any progress?", "what did i work on today on this project"])("sends today's entry to the model: %s", async (question) => {
    const { message } = await askQ(await setup(), question);
    expect(lastPrompt().system).toContain("Today is Tuesday, 2026-12-29");
    expect(lastPrompt().user).toContain("completed the MVP");
    expect(message.grounding).toBe("records");
    expect(message.sources[0]).toMatchObject({ date: "2026-12-29" });
  });

  it.each(["What did I work on last week?", "what did i work last week on this project"])("answers an empty period from the database, naming the dates: %s", async (question) => {
    const { message } = await askQ(await setup(), question);
    expect(prompts).toHaveLength(0);
    expect(message.content).toContain("between 21 Dec 2026 and 27 Dec 2026");
    expect(message.content).toContain("most recent entry is dated 29 Dec 2026");
    expect(message.grounding).toBe("none-found");
    expect(message.searched?.map((s) => s.status)).toEqual(["ok", "ok"]);
  });

  it("keeps the period for a follow-up question", async () => {
    const a = await setup();
    const first = await askQ(a, "What did I work on this week?");
    await askQ(a, "which of those is still incomplete?", first.conversationId);
    expect(lastPrompt().system).toContain("2026-12-28 to 2026-12-29");
  });

  it("does not report a failed source as an empty one", async () => {
    const a = await setup();
    const find = vi.spyOn(ProgressEntry, "countDocuments").mockImplementationOnce(() => {
      throw new Error("database unavailable");
    });
    const { message } = await askQ(a, "What did I work on last week?");
    find.mockRestore();
    expect(message.grounding).toBe("retrieval-failed");
    expect(message.content).toContain("progress entries");
    expect(message.content).not.toContain("No work is recorded");
  });
});
