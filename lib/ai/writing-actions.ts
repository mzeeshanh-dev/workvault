/**
 * Writing actions offered in the editor. Shared by client (menu) and server (prompts/limits).
 * This is a single-shot rewrite tool, not a chat: there is no conversation history.
 */

export const WRITING_ACTIONS = ["improve", "professional", "summarize", "grammar", "concise", "progress_summary"] as const;
export type WritingAction = (typeof WRITING_ACTIONS)[number];

export interface WritingActionDefinition {
  id: WritingAction;
  label: string;
  description: string;
  instruction: string;
  maxOutputTokens: number;
  temperature: number;
}

export const WRITING_ACTION_DEFINITIONS: Record<WritingAction, WritingActionDefinition> = {
  improve: {
    id: "improve",
    label: "Improve wording",
    description: "Clearer phrasing, same meaning",
    instruction: "Improve the clarity and flow of the text while keeping its meaning, facts and level of detail unchanged.",
    maxOutputTokens: 1500,
    temperature: 0.3,
  },
  professional: {
    id: "professional",
    label: "Make professional",
    description: "Formal engineering tone",
    instruction: "Rewrite the text in a professional, neutral engineering tone suitable for project documentation.",
    maxOutputTokens: 1500,
    temperature: 0.3,
  },
  summarize: {
    id: "summarize",
    label: "Summarize",
    description: "Short summary of the selection",
    instruction: "Summarize the text in a few sentences, keeping only information that is explicitly stated.",
    maxOutputTokens: 600,
    temperature: 0.2,
  },
  grammar: {
    id: "grammar",
    label: "Fix grammar",
    description: "Spelling and grammar only",
    instruction:
      "Correct spelling, grammar and punctuation only. Do not change wording, tone or structure beyond what the corrections require.",
    maxOutputTokens: 1500,
    temperature: 0,
  },
  concise: {
    id: "concise",
    label: "Make concise",
    description: "Remove redundancy",
    instruction: "Make the text more concise by removing redundancy and filler, without dropping any facts.",
    maxOutputTokens: 1200,
    temperature: 0.2,
  },
  progress_summary: {
    id: "progress_summary",
    label: "Progress summary",
    description: "Rough notes → status update",
    instruction:
      "Convert these rough engineering notes into a short professional progress summary. Report work as done only if the notes say it was done; keep pending or unfinished items explicitly pending.",
    maxOutputTokens: 1000,
    temperature: 0.3,
  },
};

/** Maximum characters sent to the model per request. */
export const MAX_WRITING_INPUT_CHARS = 12000;
