import * as storage from "./storage.js";
import {
  blankRow, cutRow, fillRow, insertRow, moveRow, pasteRow, placeMany, withoutBlanks,
} from "./list-edit.js";

const state = {
  summaries: [],
  source: null,
  ticked: new Set(),
  view: "grid",
  list: newList(),
  selected: 0,
  clipboard: null,
  dirty: false,
};

const $ = (id) => document.getElementById(id);

function newList() {
  return { id: null, name: "", group: "", rows: [blankRow(), blankRow(), blankRow()] };
}

// Builds elements with textContent only, so saved text can never become page markup.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null));
  return node;
}

function showStatus(message, isError = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", isError);
}

async function guarded(work) {
  try {
    await work();
  } catch (err) {
    showStatus(err.message, true);
  }
}

function okToLeave() {
  return !state.dirty || confirm(`Discard your changes to "${state.list.name || "this list"}"?`);
}

function markDirty() {
  state.dirty = true;
  showStatus("Unsaved changes");
}

function picture(row, className) {
  return row.media
    ? el("img", { src: row.media, alt: row.text, class: className, draggable: false })
    : el("span", { class: `${className} empty`, "aria-hidden": "true" });
}

// Select column

function renderSelect() {
  const nav = $("select");
  nav.replaceChildren();

  const lists = state.summaries.filter((item) => item.kind === "list");
  const groups = [...new Set(lists.map((item) => item.group))];
  for (const group of groups) {
    nav.append(selectSection(group || "Other lists", lists.filter((item) => item.group === group)));
  }
  nav.append(selectSection("Categories", state.summaries.filter((item) => item.kind === "category")));

  $("groups").replaceChildren(...groups.filter(Boolean).map((value) => el("option", { value })));
}

function selectSection(title, items) {
  return el("div", { class: "select-group" },
    el("h3", {}, title),
    el("ul", {}, ...items.map((item) => el("li", { class: item.id === state.source?.id ? "current" : "" },
      el("button", {
        type: "button",
        class: "link",
        title: "Show in Source",
        onclick: () => guarded(() => showInSource(item.id)),
      }, item.name),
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

async function showInSource(id) {
  state.source = await storage.getList(id);
  state.ticked = new Set();
  renderSelect();
  renderSource();
}

function renderSource() {
  const box = $("source");
  $("source-name").textContent = state.source?.name ?? "";
  $("view-rows").setAttribute("aria-pressed", state.view === "rows");
  $("view-grid").setAttribute("aria-pressed", state.view === "grid");
  $("add-ticked").disabled = state.ticked.size === 0;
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
      onchange: (event) => {
        if (event.target.checked) state.ticked.add(index);
        else state.ticked.delete(index);
        $("add-ticked").disabled = state.ticked.size === 0;
      },
    }),
    el("button", {
      type: "button",
      class: "picture-button",
      title: "Put in the selected row",
      onclick: () => applyEdit(fillRow(state.list.rows, state.selected, row)),
    }, picture(row, "source-picture"), el("span", { class: "caption" }, row.text)),
  )));
}

// List column

function applyEdit({ rows, selected }) {
  state.list.rows = rows;
  state.selected = selected;
  markDirty();
  renderRows();
}

function renderRows() {
  $("rows").replaceChildren(...state.list.rows.map((row, index) => {
    const position = `row ${index + 1}`;
    return el("li", { class: index === state.selected ? "row selected" : "row" },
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
      picture(row, "row-picture"),
      el("input", {
        type: "text",
        class: "row-text",
        value: row.text,
        maxLength: 2000,
        placeholder: "Text",
        "aria-label": `Text for ${position}`,
        oninput: (event) => {
          row.text = event.target.value;
          markDirty();
        },
      }),
      el("input", {
        type: "text",
        class: "row-label",
        value: row.label,
        maxLength: 40,
        placeholder: "Label",
        "aria-label": `Label for ${position}, such as a time`,
        oninput: (event) => {
          row.label = event.target.value;
          markDirty();
        },
      }),
    );
  }));
  $("paste-row").disabled = !state.clipboard;
}

function renderListFields() {
  $("list-name").value = state.list.name;
  $("list-group").value = state.list.group;
  $("delete-list").hidden = state.list.id === null;
}

function setList(list) {
  state.list = list;
  state.selected = list.rows.findIndex((row) => !row.media && !row.text && !row.label);
  if (state.selected < 0) state.selected = 0;
  state.dirty = false;
  renderListFields();
  renderRows();
}

async function openList(id) {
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
  if (state.source?.id === saved.id) await showInSource(saved.id);
  showStatus(`Saved "${saved.name}"`);
}

async function deleteCurrentList() {
  if (!confirm(`Delete "${state.list.name}"? This can't be undone.`)) return;
  await storage.deleteList(state.list.id);
  if (state.source?.id === state.list.id) {
    state.source = null;
    renderSource();
  }
  const { name } = state.list;
  setList(newList());
  await refreshSummaries();
  showStatus(`Deleted "${name}"`);
}

// Wiring

function setView(view) {
  state.view = view;
  renderSource();
}

$("view-rows").addEventListener("click", () => setView("rows"));
$("view-grid").addEventListener("click", () => setView("grid"));

$("add-ticked").addEventListener("click", () => {
  const items = state.source.rows.filter((row, index) => state.ticked.has(index));
  applyEdit(placeMany(state.list.rows, state.selected, items));
  state.ticked = new Set();
  renderSource();
});

$("cut-row").addEventListener("click", () => {
  const { clipboard, ...edit } = cutRow(state.list.rows, state.selected);
  state.clipboard = clipboard;
  applyEdit(edit);
});
$("insert-row").addEventListener("click", () => applyEdit(insertRow(state.list.rows, state.selected)));
$("paste-row").addEventListener("click", () => {
  // A copy, so pasting twice doesn't leave two rows sharing their text.
  applyEdit(pasteRow(state.list.rows, state.selected, { ...state.clipboard }));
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
  state.list.name = event.target.value;
  markDirty();
});
$("list-group").addEventListener("input", (event) => {
  state.list.group = event.target.value;
  markDirty();
});

window.addEventListener("beforeunload", (event) => {
  if (state.dirty) event.preventDefault();
});

Sortable.create($("rows"), {
  handle: ".grip",
  animation: 120,
  onEnd: ({ oldIndex, newIndex }) => {
    if (oldIndex === newIndex) return;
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
