// View definitions: how a shared list is shown. A shared view is (a list) × (a definition), so
// /s/<code> can show list 66 as a plain list, as next/back steps, or as chores to tick off.
// A definition is a template plus its settings. Templates are code (src/share-page.ts and
// client/share.ts); a new definition is usually just a new entry here.
export type Template = "rows" | "steps";

export type ViewDef = {
  name: string;
  label: string;
  template: Template;
  // Each row gets a tick box. Ticks stay in that phone's browser; the list itself never changes.
  checkboxes?: boolean;
};

export const VIEW_DEFS: readonly ViewDef[] = [
  { name: "def.list", label: "List", template: "rows" },
  { name: "def.np", label: "Next / Back, one step at a time", template: "steps" },
  { name: "def.chores", label: "Chores or shopping, tick off", template: "rows", checkboxes: true },
];

export const DEFAULT_VIEW = "def.list";

export const viewDef = (name: string) => VIEW_DEFS.find((def) => def.name === name) ?? null;

// Share codes: random, without look-alike letters, so they can be read off a phone.
export const SHARE_CODE = /^[2-9a-hjkmnp-zA-HJ-NP-Z]{8}$/;
