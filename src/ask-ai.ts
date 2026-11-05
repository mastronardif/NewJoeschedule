// The AI button: turns a request such as "a 3 row list of a boy planting a flower" into rows.
// For now the answer is made up here. Later the prompt goes to the AI gateway (see PLAN.md),
// which answers with text in the same JSON form, so only askAi changes.
import { readFileSync } from "node:fs";

export const MAX_ASK = 300;
const MAX_ROWS = 12;

// One row of the AI's answer: the step's text and words to search for its picture.
export type AiRow = { text: string; search: string };
export type AiList = { name: string; rows: AiRow[] };

export class AiAnswerError extends Error {}

const PROMPT = readFileSync(new URL("../prompts/make-list.txt", import.meta.url), "utf8");

export function buildPrompt(task: string) {
  const text = PROMPT.split(/\r?\n/).filter((line) => !line.trim().startsWith("#")).join("\n");
  return text.replace("{task}", task).trim();
}

// Reads the AI's answer, which should be only JSON but may come wrapped in ```json fences or a
// sentence. Throws AiAnswerError if it isn't a list we can use.
export function parseAiList(answer: string): AiList {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  let data: unknown;
  try {
    data = JSON.parse(answer.slice(start, end + 1));
  } catch {
    throw new AiAnswerError("The answer wasn't JSON");
  }
  const { name, rows } = (data ?? {}) as { name?: unknown; rows?: unknown };
  if (typeof name !== "string" || !name.trim()) throw new AiAnswerError("The answer has no list name");
  if (!Array.isArray(rows) || rows.length === 0) throw new AiAnswerError("The answer has no rows");
  return {
    name: name.trim().slice(0, 200),
    rows: rows.slice(0, MAX_ROWS).map((row) => {
      const { text, search } = (row ?? {}) as { text?: unknown; search?: unknown };
      if (typeof text !== "string" || !text.trim()) throw new AiAnswerError("A row has no text");
      return {
        text: text.trim().slice(0, 200),
        search: typeof search === "string" && search.trim() ? search.trim().slice(0, 100) : text.trim().slice(0, 100),
      };
    }),
  };
}

// A made-up answer, so the button, the form and the pictures can be tried before the gateway exists.
// It knows a few routines; anything else gets general steps about the request.
// Each step has its own search words, as the real AI's will. The most important word comes
// first, because Bing's safe search only uses the first word (seen 2026-11-04).
// rank: which steps to keep when fewer are asked for, 1 first.
type Step = { rank: number; text: string; search: string };
const ROUTINES: { match: RegExp; name: string; steps: Step[] }[] = [
  {
    match: /plant|flower|seed|garden/i,
    name: "Planting a flower",
    steps: [
      { rank: 5, text: "Get a pot and soil", search: "flowerpot with soil" },
      { rank: 3, text: "Dig a hole", search: "shovel digging a hole" },
      { rank: 1, text: "Put the seed in", search: "seeds planted in soil" },
      { rank: 4, text: "Cover it with soil", search: "soil covering a seed" },
      { rank: 2, text: "Water the flower", search: "watering can and flower" },
      { rank: 6, text: "Watch it grow", search: "sprout growing" },
    ],
  },
  {
    match: /teeth|tooth|brush/i,
    name: "Brushing teeth",
    steps: [
      { rank: 4, text: "Wet the toothbrush", search: "toothbrush under running water" },
      { rank: 1, text: "Put on toothpaste", search: "toothpaste on a toothbrush" },
      { rank: 2, text: "Brush your teeth", search: "child brushing teeth" },
      { rank: 3, text: "Spit and rinse", search: "rinse cup in bathroom" },
      { rank: 5, text: "Put the brush away", search: "toothbrush holder" },
      { rank: 6, text: "Smile!", search: "smile with clean teeth" },
    ],
  },
  {
    match: /hand|wash/i,
    name: "Washing hands",
    steps: [
      { rank: 3, text: "Turn on the water", search: "faucet running water" },
      { rank: 1, text: "Use soap", search: "soap bar and bubbles" },
      { rank: 4, text: "Scrub for 20 seconds", search: "scrubbing hands with soap" },
      { rank: 5, text: "Rinse", search: "rinsing hands under faucet" },
      { rank: 2, text: "Dry your hands", search: "towel drying hands" },
      { rank: 6, text: "Turn off the water", search: "faucet turned off" },
    ],
  },
  {
    match: /dress|clothes/i,
    name: "Getting dressed",
    steps: [
      { rank: 4, text: "Underwear", search: "underwear for kids" },
      { rank: 1, text: "Shirt", search: "t-shirt" },
      { rank: 2, text: "Pants", search: "pants for kids" },
      { rank: 5, text: "Socks", search: "socks pair" },
      { rank: 3, text: "Shoes", search: "sneakers" },
      { rank: 6, text: "Jacket", search: "jacket for kids" },
    ],
  },
  {
    match: /bed|sleep|night/i,
    name: "Bedtime",
    steps: [
      { rank: 4, text: "Take a bath", search: "bathtub with bubbles" },
      { rank: 1, text: "Put on pajamas", search: "pajamas for kids" },
      { rank: 5, text: "Brush your teeth", search: "toothbrush and toothpaste" },
      { rank: 2, text: "Read a story", search: "storybook open" },
      { rank: 6, text: "Hug goodnight", search: "hug parent and child" },
      { rank: 3, text: "Lights out", search: "bed in dark bedroom" },
    ],
  },
  {
    match: /park|playground/i,
    name: "Going to the park",
    steps: [
      { rank: 4, text: "Put on shoes", search: "sneakers" },
      { rank: 1, text: "Walk to the park", search: "sidewalk to a park" },
      { rank: 2, text: "Play on the slide", search: "slide at a playground" },
      { rank: 5, text: "Swing", search: "swing set" },
      { rank: 6, text: "Drink water", search: "water bottle" },
      { rank: 3, text: "Go home", search: "house front door" },
    ],
  },
];

export async function mockAskAi(task: string, waitMs = 800): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  const count = Math.min(Math.max(Number(/(\d+)\s*(?:row|step|picture)/i.exec(task)?.[1] ?? 3), 1), 6);
  const routine = ROUTINES.find((item) => item.match.test(task));
  if (routine) {
    const rows = routine.steps.filter((step) => step.rank <= count).map(({ text, search }) => ({ text, search }));
    return JSON.stringify({ name: routine.name, rows });
  }
  // Steps in between search the request's own words; the first and last get their own.
  const topic = task.replace(/^.*?\b(?:list|schedule)\s+(?:of|for|about)\s+/i, "").replace(/[.?!]+$/, "").trim() || task;
  const middle = Array.from({ length: Math.max(count - 2, 0) }, (_, i) => ({ text: `Step ${i + 1}`, search: topic }));
  const rows = [{ text: "Get ready", search: "checklist" }, ...middle, { text: "All done", search: "thumbs up" }];
  return JSON.stringify({ name: topic.slice(0, 60), rows: rows.slice(-count) });
}

export type AskAi = (prompt: string, task: string) => Promise<string>;

// The prompt is built now so the real call can send it as it is. The mock only needs the task.
export const askAi: AskAi = (prompt, task) => mockAskAi(task);
