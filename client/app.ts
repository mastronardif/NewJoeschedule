import Sortable from "sortablejs";
import { looksLikeVideo, MAX_PICTURE_BYTES, WEB_LINK } from "../shared/links.ts";
import type { List, ListSummary, Row } from "../shared/types.ts";
import { setUpColumns } from "./columns.ts";
import { el, picture } from "./dom.ts";
import { PICTURE_SEARCHES } from "./picture-search.ts";
import type { PictureSearch, ResultsSearch } from "./picture-search.ts";
import { playLabel, playVideo, setUpPlayer, videoPicture } from "./player.ts";
import * as storage from "./storage.ts";
import {
  blankRow, cutRow, insertRow, isBlank, moveRow, pasteRow, placeMany, shootRow, updateRow, withoutBlanks,
} from "./list-edit.ts";
import type { Edit } from "./list-edit.ts";

// The list being edited. It has no id until it's saved for the first time.
type Draft = Pick<List, "name" | "group" | "rows"> & { id: string | null };

function newList(): Draft {
  return { id: null, name: "", group: "", rows: [blankRow(), blankRow(), blankRow()] };
}

const state = {
  summaries: [] as ListSummary[],
  source: null as List | null,
  // A web picture search shown in the Source column instead of a list.
  // The Bing search shown in the Source column, if any. Its results are in source.rows.
  web: null as { site: ResultsSearch; words: string; page: number; hasMore: boolean } | null,
  ticked: new Set<number>(),
  view: "rows" as "grid" | "rows",
  list: newList(),
  selected: 0,
  clipboard: null as Row | null,
  dirty: false,
  // True while a row is being dragged within the list, so it isn't mistaken for a dropped link.
  sorting: false,
};

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const $button = (id: string) => $(id) as HTMLButtonElement;
const $input = (id: string) => $(id) as HTMLInputElement;
const valueOf = (event: Event) => (event.target as HTMLInputElement).value;

function showStatus(message: string, isError = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", isError);
}

async function guarded(work: () => Promise<void>) {
  try {
    await work();
  } catch (err) {
    showStatus((err as Error).message, true);
  }
}

function okToLeave() {
  return !state.dirty || confirm(`Discard your changes to "${state.list.name || "this list"}"?`);
}

function markDirty() {
  state.dirty = true;
  showStatus("Unsaved changes");
}

// Asks for a link. Returns null if cancelled or not an https link, and "" to clear it.
function askForLink(kind: "picture" | "video", current: string) {
  const answer = prompt(`Paste a ${kind} link, starting with https://`, current);
  if (answer === null) return null;
  const link = answer.trim();
  if (link && !WEB_LINK.test(link)) {
    showStatus(`A ${kind} link must start with https://`, true);
    return null;
  }
  return link;
}

// A picture dragged in from another browser tab, or a link to one.
function droppedLink(data: DataTransfer) {
  const html = data.getData("text/html");
  const fromImage = html
    ? new DOMParser().parseFromString(html, "text/html").querySelector("img")?.getAttribute("src")
    : null;
  const fromLink = data.getData("text/uri-list").split(/\r?\n/).find((line) => line && !line.startsWith("#"));
  return [fromImage, fromLink].find((link) => link && WEB_LINK.test(link)) ?? null;
}

// Sets a row's video, then fills in its picture and text from the video if the row has none.
async function addVideo(index: number, link: string) {
  const edit = updateRow(state.list.rows, index, { video: link });
  applyEdit(edit);
  const row = edit.rows[index];
  if (!link || (row.picture && row.text)) return;

  showStatus("Getting the video's picture…");
  const info = await storage.videoInfo(link).catch(() => null);
  // Find the row again, since it may have moved while waiting.
  const at = state.list.rows.indexOf(row);
  if (at < 0 || row.video !== link) return;
  if (!info?.picture && !info?.title) {
    showStatus("Couldn't get a picture for that video", true);
    return;
  }
  const { rows } = updateRow(state.list.rows, at, {
    picture: row.picture || info.picture,
    text: row.text || info.title,
  });
  applyEdit({ rows, selected: state.selected });
}

// Saves a pasted, dropped or chosen picture and puts it in a row. Only the picture changes.
async function addPictureFile(index: number, file: File) {
  if (file.size > MAX_PICTURE_BYTES) {
    showStatus("That picture is too large. Pictures can be up to 5 MB.", true);
    return;
  }
  const row = state.list.rows[index] ?? blankRow();
  showStatus("Saving the picture…");
  const { picture } = await storage.savePicture(file);
  // Find the row again, since it may have moved while saving.
  const at = state.list.rows.indexOf(row);
  applyEdit(updateRow(state.list.rows, at < 0 ? index : at, { picture }));
  showStatus("Picture saved. Save the list to keep it there.");
}

const imageFile = (files: Iterable<File>) => [...files].find((file) => file.type.startsWith("image/")) ?? null;

const carriesLink = (event: DragEvent) =>
  !state.sorting && !!event.dataTransfer?.types.some((type) => type === "text/uri-list" || type === "Files");

// Select column

function renderSelect() {
  const nav = $("select");
  nav.replaceChildren();

  const lists = state.summaries.filter((item) => item.kind === "list");
  const groups = [...new Set(lists.map((item) => item.group))];
  for (const group of groups) {
    nav.append(selectSection(group || "Other lists", lists.filter((item) => item.group === group)));
  }
  // Ready-made sets from the old site's library come first; the rest are the samples.
  const categories = state.summaries.filter((item) => item.kind === "category");
  const library = categories.filter((item) => item.group === "Library");
  if (library.length) nav.append(selectSection("Library ★", library));
  nav.append(selectSection("Categories", categories.filter((item) => item.group !== "Library")));

  $("groups").replaceChildren(...groups.filter(Boolean).map((value) => el("option", { value })));
}

function selectSection(title: string, items: ListSummary[]) {
  return el("div", { class: "select-group" },
    el("h3", {}, title),
    el("ul", {}, ...items.map((item) => el("li", { class: !state.web && item.id === state.source?.id ? "current" : "" },
      el("button", {
        type: "button",
        class: "link",
        title: "Show in Source",
        onclick: () => guarded(() => showInSource(item.id)),
      }, item.name),
      el("a", {
        class: "small",
        href: `view.html?list=${item.id}`,
        target: "_blank",
        title: "Open in a new tab, as a list or as cards to print",
        "aria-label": `View ${item.name} in a new tab`,
      }, "View"),
      item.kind === "list"
        ? el("button", {
          type: "button",
          class: "small",
          "aria-label": `Edit ${item.name}`,
          onclick: () => guarded(() => openList(item.id)),
        }, "Edit")
        : null,
    ))),
  );
}

// Source column

async function showInSource(id: string) {
  state.source = await storage.getList(id);
  state.web = null;
  state.ticked = new Set();
  renderSelect();
  renderSource();
}

function searchPictures(site: PictureSearch) {
  const words = $input("search-words").value.trim();
  if (!words) {
    showStatus("Type what you're looking for first", true);
    $("search-words").focus();
    return;
  }
  if (site.opens === "tab") {
    window.open(site.address(words), "_blank", "noopener,noreferrer");
    showStatus(`${site.name} opened in a new tab. Copy a picture there, then select a row and press Ctrl+V.`);
    return;
  }
  guarded(() => showSearchPage(site, words, 1));
}

// Search results go in the Source column as a list of rows, so point and shoot works on them.
async function showSearchPage(site: ResultsSearch, words: string, page: number) {
  showStatus(`Searching ${site.name}…`);
  const videos = site.finds === "videos";
  const found = videos
    ? await storage.searchVideos(words)
    : await storage.searchPictures(words, page);
  state.source = {
    id: "search",
    kind: "category",
    name: `${site.name}: ${words}`,
    group: "",
    rows: found.results.map(({ picture, ...rest }) => ({ picture, video: "", text: "", ...rest })),
  };
  state.web = { site, words, page: found.page, hasMore: found.hasMore };
  state.ticked = new Set();
  renderSelect();
  renderSource();
  const what = videos ? "videos" : "pictures";
  showStatus(found.results.length
    ? `Page ${found.page}. Select a row in your list, then click ${videos ? "a video's row" : "a picture"}.`
    : `No ${what} found. Try other words.`);
}

// The AI's answer shows in the Source column under this id, like a search.
const AI_SOURCE = "ai";

// Each AI row's picture search words, which the picker starts from.
const aiPictures = new WeakMap<Row, string>();

async function askAi(ask: string) {
  const answer = await storage.askAi(ask);
  const rows = answer.rows.map(({ search, ...row }) => {
    aiPictures.set(row, search);
    return row;
  });
  state.source = { id: AI_SOURCE, kind: "category", name: `AI: ${answer.name}`, group: "", rows };
  state.web = null;
  state.ticked = new Set();
  renderSelect();
  renderSource();
  showStatus("Select a row in your list, then click an AI row. Or tick them and use Add ticked →.");
}

// The picture picker: Bing's pictures for an AI row's words, in a popup. Clicking one puts it in
// that Source row and keeps the row's text. The words can be changed to search again.
const picker = { row: null as Row | null, words: "", page: 1, asked: 0 };
const pickerDialog = $("picker") as HTMLDialogElement;

function pickerMessage(text: string, isError = false) {
  $("picker-message").textContent = text;
  $("picker-message").classList.toggle("error", isError);
}

function openPicker(row: Row) {
  picker.row = row;
  $("picker-title").textContent = `Pick a picture for "${row.text}"`;
  $input("picker-words").value = aiPictures.get(row) ?? row.text;
  $("picker-grid").replaceChildren();
  pickerDialog.showModal();
  guarded(() => showPickerPage($input("picker-words").value.trim(), 1));
}

async function showPickerPage(words: string, page: number) {
  if (!words) {
    pickerMessage("Type what you're looking for first", true);
    return;
  }
  // Only the latest search is shown, if an earlier one answers late.
  const asked = ++picker.asked;
  pickerMessage("Searching Bing…");
  try {
    const found = await storage.searchPictures(words, page);
    if (asked !== picker.asked) return;
    Object.assign(picker, { words, page: found.page });
    renderPicker(found.results.map((result) => result.picture), found.hasMore);
    pickerMessage(found.results.length ? `Page ${found.page}. Click a picture to use it.` : "No pictures found. Try other words.");
  } catch (err) {
    if (asked === picker.asked) pickerMessage((err as Error).message, true);
  }
}

function renderPicker(pictures: string[], hasMore: boolean) {
  const current = picker.row?.picture;
  $("picker-grid").replaceChildren(...pictures.map((link, index) => el("button", {
    type: "button",
    title: "Use this picture",
    "aria-label": `Use picture ${index + 1}`,
    "aria-current": String(link === current),
    onclick: () => usePickedPicture(link),
  }, picture({ picture: link, video: "", text: "" }, "picker-picture"))));
  const go = (to: number) => () => guarded(() => showPickerPage(picker.words, to));
  $("picker-pager").replaceChildren(
    el("button", { type: "button", disabled: picker.page === 1, onclick: go(picker.page - 1) }, "‹ Previous"),
    el("span", {}, `Page ${picker.page}`),
    el("button", { type: "button", disabled: !hasMore, onclick: go(picker.page + 1) }, "Next ›"),
  );
}

function usePickedPicture(link: string) {
  const row = picker.row;
  pickerDialog.close();
  if (!row) return;
  row.picture = link;
  // Next time the picker opens on the words that found this picture.
  aiPictures.set(row, picker.words);
  renderSource();
  showStatus("Picture changed. Select a row in your list, then click the AI row.");
}

// Bing and AI results point at Bing's pictures, so shooting one saves a copy first. The result
// is updated too, so shooting it again doesn't copy it again. YouTube's pictures stay links,
// like a pasted YouTube link's, since YouTube keeps one at a fixed address for each video.
async function keepCopy(row: Row) {
  const fromBing = state.web?.site.finds === "pictures" || state.source?.id === AI_SOURCE;
  if (!fromBing || !/^https:/.test(row.picture)) return row;
  showStatus("Saving the picture…");
  const { picture } = await storage.copySearchPicture(row.picture);
  row.picture = picture;
  return { ...row };
}

// Point and shoot from the Source column.
async function shoot(row: Row) {
  const at = state.selected;
  const copy = await keepCopy(row);
  applyEdit({ rows: shootRow(state.list.rows, at, copy).rows, selected: state.selected });
}

function renderPager() {
  const pager = $("source-pager");
  pager.hidden = !state.web;
  if (!state.web) return;
  const { site, words, page, hasMore } = state.web;
  const go = (to: number) => () => guarded(() => showSearchPage(site, words, to));
  pager.replaceChildren(
    el("button", { type: "button", disabled: page === 1, onclick: go(page - 1) }, "‹ Previous"),
    el("span", {}, `Page ${page}`),
    el("button", { type: "button", disabled: !hasMore, onclick: go(page + 1) }, "Next ›"),
  );
}

function renderSource() {
  const box = $("source");
  renderPager();
  $("source-name").textContent = state.source?.name ?? "";
  $("view-rows").setAttribute("aria-pressed", String(state.view === "rows"));
  $("view-grid").setAttribute("aria-pressed", String(state.view === "grid"));
  $button("add-ticked").disabled = state.ticked.size === 0;
  box.className = state.view === "grid" ? "source-grid" : "source-rows";

  if (!state.source) {
    box.replaceChildren(el("p", { class: "hint" }, "Pick a list or category to see its pictures."));
    return;
  }
  box.replaceChildren(...state.source.rows.map((row, index) => el("div", { class: "source-item" },
    el("input", {
      type: "checkbox",
      checked: state.ticked.has(index),
      "aria-label": `Tick ${row.text || "this picture"}`,
      onchange: (event: Event) => {
        if ((event.target as HTMLInputElement).checked) state.ticked.add(index);
        else state.ticked.delete(index);
        $button("add-ticked").disabled = state.ticked.size === 0;
      },
    }),
    el("button", {
      type: "button",
      class: "picture-button",
      title: "Copy into the selected row",
      onclick: () => guarded(() => shoot(row)),
    }, picture(row, "source-picture"), el("span", { class: "caption" }, row.text)),
    aiPictures.has(row)
      ? el("button", {
        type: "button",
        class: "small pick-picture",
        title: "Choose a different picture for this step",
        "aria-label": `Pick a picture for ${row.text}`,
        onclick: () => openPicker(row),
      }, "Pick picture…")
      : null,
    // Sits over the picture, so clicking the video plays it and clicking anywhere else copies the row.
    row.video
      ? el("span", { class: "play-area" }, el("button", {
        type: "button",
        class: "play-button",
        title: "Play the video",
        "aria-label": playLabel(row),
        onclick: () => playVideo(row.video),
      }, "▶"))
      : null,
  )));
}

// List column

function applyEdit({ rows, selected }: Edit) {
  state.list.rows = rows;
  state.selected = selected;
  markDirty();
  renderRows();
}

function renderRows() {
  $("rows").replaceChildren(...state.list.rows.map((row, index) => {
    const position = `row ${index + 1}`;
    const dropTarget = (event: DragEvent, on: boolean) =>
      (event.currentTarget as Element).classList.toggle("drop-target", on);
    return el("li", {
      class: index === state.selected ? "row selected" : "row",
      ondragover: (event: DragEvent) => {
        if (!carriesLink(event)) return;
        event.preventDefault();
        dropTarget(event, true);
      },
      ondragleave: (event: DragEvent) => dropTarget(event, false),
      ondrop: (event: DragEvent) => {
        if (!carriesLink(event)) return;
        event.preventDefault();
        dropTarget(event, false);
        const data = event.dataTransfer as DataTransfer;
        const file = imageFile(data.files);
        if (file) {
          guarded(() => addPictureFile(index, file));
          return;
        }
        const link = droppedLink(data);
        if (!link) {
          showStatus("Only https:// pictures and links can be dropped here", true);
        } else if (looksLikeVideo(link)) {
          guarded(() => addVideo(index, link));
        } else {
          applyEdit(updateRow(state.list.rows, index, { picture: link }));
        }
      },
    },
      el("span", { class: "grip", title: "Drag to move", "aria-hidden": "true" }, "⠿"),
      el("input", {
        type: "radio",
        name: "selected-row",
        checked: index === state.selected,
        "aria-label": `Select ${position}`,
        onchange: () => {
          state.selected = index;
          renderRows();
        },
      }),
      videoPicture(row, "row-picture"),
      el("textarea", {
        class: "row-text",
        rows: 1,
        value: row.text,
        maxLength: 2000,
        placeholder: "Text",
        title: "Ctrl+Enter starts a new line",
        "aria-label": `Text for ${position}. Ctrl+Enter starts a new line.`,
        onkeydown: newLineOnCtrlEnter,
        oninput: (event: Event) => {
          row.text = valueOf(event);
          fitHeight(event.target as HTMLTextAreaElement);
          markDirty();
        },
      }),
    );
  }));
  $button("paste-row").disabled = !state.clipboard;
  if (!sizesItself()) for (const box of $("rows").querySelectorAll<HTMLTextAreaElement>(".row-text")) fitHeight(box);
}

// A row's words stay one line unless asked: Enter alone does nothing, as before, and
// Ctrl+Enter (Cmd+Enter on a Mac) or Shift+Enter starts a new line.
function newLineOnCtrlEnter(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.isComposing) return;
  const box = event.target as HTMLTextAreaElement;
  if (event.shiftKey) return;
  event.preventDefault();
  if (!event.ctrlKey && !event.metaKey) return;
  if (box.value.length >= box.maxLength) return;
  box.setRangeText("\n", box.selectionStart, box.selectionEnd, "end");
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

// The text box grows with its lines. Browsers with field-sizing do it in CSS.
function sizesItself() {
  return CSS.supports("field-sizing", "content");
}
function fitHeight(box: HTMLTextAreaElement) {
  if (sizesItself()) return;
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight + 2}px`;
}

function renderListFields() {
  $input("list-name").value = state.list.name;
  $input("list-group").value = state.list.group;
  $("delete-list").hidden = state.list.id === null;
}

function setList(list: Draft) {
  state.list = list;
  state.selected = Math.max(list.rows.findIndex(isBlank), 0);
  state.dirty = false;
  renderListFields();
  renderRows();
}

async function openList(id: string) {
  if (!okToLeave()) return;
  const list = await storage.getList(id);
  setList({ ...list, rows: [...list.rows, blankRow()] });
  showStatus(`Editing "${list.name}"`);
}

async function refreshSummaries() {
  state.summaries = await storage.allLists();
  renderSelect();
}

async function saveList() {
  const name = state.list.name.trim();
  if (!name) {
    showStatus("Give the list a name first", true);
    $("list-name").focus();
    return;
  }
  const payload = { name, group: state.list.group, rows: withoutBlanks(state.list.rows) };
  const saved = state.list.id === null
    ? await storage.createList(payload)
    : await storage.updateList(state.list.id, payload);
  setList({ ...saved, rows: [...saved.rows, blankRow()] });
  await refreshSummaries();
  // Refresh the Source column if it's showing this list, but leave a web search open.
  if (!state.web && state.source?.id === saved.id) await showInSource(saved.id);
  showStatus(`Saved "${saved.name}"`);
}

async function deleteCurrentList() {
  const { id, name } = state.list;
  if (id === null || !confirm(`Delete "${name}"? This can't be undone.`)) return;
  await storage.deleteList(id);
  if (state.source?.id === id) {
    state.source = null;
    renderSource();
  }
  setList(newList());
  await refreshSummaries();
  showStatus(`Deleted "${name}"`);
}

// Wiring

function setView(view: typeof state.view) {
  state.view = view;
  renderSource();
}

const resetColumns = setUpColumns(
  document.querySelector(".columns") as HTMLElement,
  [...document.querySelectorAll<HTMLElement>(".column-bar")] as [HTMLElement, HTMLElement],
  $button("select-collapse"),
);

// The profile button: initials at the top right, and a small card when clicked.
const profile = $("profile") as HTMLDialogElement;
storage.me().then(({ name, initials, email, admin }) => {
  $("profile-open").textContent = initials;
  $("profile-open").title = `${name}: profile`;
  $("profile-open").setAttribute("aria-label", `Profile for ${name}`);
  $("profile-initials").textContent = initials;
  $("profile-name").textContent = name;
  $("profile-note").textContent = `Signed in as ${email}`;
  $("profile-users").hidden = !admin;
  $("profile-open").hidden = false;
  storage.watchUser(email);
}).catch(() => {});
$("profile-signout").addEventListener("click", async () => {
  await storage.logout();
  location.href = "login.html";
});
$("profile-open").addEventListener("click", () => profile.showModal());
$("profile-close").addEventListener("click", () => profile.close());
// A click outside the card closes it, like a menu.
profile.addEventListener("click", (event) => {
  if (event.target === profile) profile.close();
});
$("profile-columns").addEventListener("click", () => {
  resetColumns();
  profile.close();
  showStatus("Column widths are back to normal");
});

$("search-buttons").replaceChildren(...PICTURE_SEARCHES.map((site) => el("button", {
  type: site.opens === "results" ? "submit" : "button",
  class: site.opens === "results" ? "primary" : "",
  title: site.opens === "results"
    ? `Show ${site.name} ${site.finds} in the Source column`
    : `Open ${site.name} pictures in a new tab`,
  onclick: (event: Event) => {
    event.preventDefault();
    searchPictures(site);
  },
}, site.opens === "tab" ? `${site.name} ↗` : site.name)));
// Enter searches the first site that shows results in the Source column.
$("picture-search").addEventListener("submit", (event) => {
  event.preventDefault();
  const site = PICTURE_SEARCHES.find((item) => item.opens === "results");
  if (site) searchPictures(site);
});

// The AI form stays open while it thinks, and shows any problem itself.
const aiDialog = $("ai") as HTMLDialogElement;
const aiMessage = (text: string, isError = false) => {
  $("ai-message").textContent = text;
  $("ai-message").classList.toggle("error", isError);
};
$("ai-open").addEventListener("click", () => {
  aiMessage("");
  aiDialog.showModal();
  $("ai-ask").focus();
  // The note about practice answers shows until the server says the AI is real.
  storage.aiInfo().then(({ real }) => { $("ai-practice").hidden = real; }).catch(() => {});
});
$("ai-cancel").addEventListener("click", () => aiDialog.close());
$("ai-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const ask = ($("ai-ask") as HTMLTextAreaElement).value.trim();
  if (!ask) return;
  $button("ai-send").disabled = true;
  aiMessage("Thinking… and finding pictures");
  try {
    await askAi(ask);
    aiDialog.close();
  } catch (err) {
    aiMessage((err as Error).message, true);
  } finally {
    $button("ai-send").disabled = false;
  }
});

$("picker-close").addEventListener("click", () => pickerDialog.close());
$("picker-form").addEventListener("submit", (event) => {
  event.preventDefault();
  guarded(() => showPickerPage($input("picker-words").value.trim(), 1));
});
// Clicking outside the popup closes it, as on the view page.
pickerDialog.addEventListener("click", (event) => {
  if (event.target === pickerDialog) pickerDialog.close();
});

$("view-rows").addEventListener("click", () => setView("rows"));
$("view-grid").addEventListener("click", () => setView("grid"));

$("add-ticked").addEventListener("click", () => guarded(async () => {
  if (!state.source) return;
  const at = state.selected;
  const ticked = state.source.rows.filter((row, index) => state.ticked.has(index));
  const items = await Promise.all(ticked.map(keepCopy));
  applyEdit({ rows: placeMany(state.list.rows, at, items).rows, selected: state.selected });
  state.ticked = new Set();
  renderSource();
}));

$("cut-row").addEventListener("click", () => {
  const { clipboard, ...edit } = cutRow(state.list.rows, state.selected);
  state.clipboard = clipboard;
  applyEdit(edit);
});
$("insert-row").addEventListener("click", () => applyEdit(insertRow(state.list.rows, state.selected)));
$("paste-row").addEventListener("click", () => {
  if (!state.clipboard) return;
  // A copy, so pasting twice doesn't leave two rows sharing their text.
  applyEdit(pasteRow(state.list.rows, state.selected, { ...state.clipboard }));
});

$("picture-link").addEventListener("click", () => {
  const link = askForLink("picture", state.list.rows[state.selected]?.picture ?? "");
  if (link === null) return;
  // A video page isn't a picture, so treat it as the row's video.
  if (link && looksLikeVideo(link)) {
    guarded(() => addVideo(state.selected, link));
    return;
  }
  // Changes only the picture. An empty link clears it.
  applyEdit(updateRow(state.list.rows, state.selected, { picture: link }));
});
$("upload-picture").addEventListener("click", () => $input("picture-file").click());
$("picture-file").addEventListener("change", () => {
  const input = $input("picture-file");
  const file = imageFile(input.files ?? []);
  input.value = "";
  if (file) guarded(() => addPictureFile(state.selected, file));
});

// Ctrl+V with a picture on the clipboard, such as a Snipping Tool snip, puts it in the
// selected row. Pasting text into a text box works as usual.
document.addEventListener("paste", (event) => {
  const file = imageFile(event.clipboardData?.files ?? []);
  if (!file) return;
  event.preventDefault();
  guarded(() => addPictureFile(state.selected, file));
});

$("video-link").addEventListener("click", () => {
  const link = askForLink("video", state.list.rows[state.selected]?.video ?? "");
  if (link === null) return;
  guarded(() => addVideo(state.selected, link));
});

$("new-list").addEventListener("click", () => {
  if (!okToLeave()) return;
  setList(newList());
  showStatus("New list");
  $("list-name").focus();
});
$("save-list").addEventListener("click", () => guarded(saveList));
$("delete-list").addEventListener("click", () => guarded(deleteCurrentList));

$("list-name").addEventListener("input", (event) => {
  state.list.name = valueOf(event);
  markDirty();
});
$("list-group").addEventListener("input", (event) => {
  state.list.group = valueOf(event);
  markDirty();
});

setUpPlayer();

window.addEventListener("beforeunload", (event) => {
  if (state.dirty) event.preventDefault();
});

Sortable.create($("rows"), {
  handle: ".grip",
  animation: 120,
  onStart: () => {
    state.sorting = true;
  },
  onEnd: ({ oldIndex, newIndex }) => {
    state.sorting = false;
    if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
    applyEdit(moveRow(state.list.rows, oldIndex, newIndex));
  },
});

setList(newList());
renderSource();
guarded(async () => {
  await refreshSummaries();
  const first = state.summaries.find((item) => item.kind === "category");
  if (first) await showInSource(first.id);
});
