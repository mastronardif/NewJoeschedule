// The read-only page a shared link opens: a list × a view definition (shared/views.ts), built
// here on the server so the phone only needs a browser. client/share.ts adds the moving parts
// (Next/Back, tick boxes), and the page still shows every row without it.
import { youTubeThumbnail } from "../shared/links.ts";
import type { List, Row } from "../shared/types.ts";
import type { ViewDef } from "../shared/views.ts";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

// Saved text and links go through here, so nothing in a list can become page markup.
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ENTITIES[c]);

// Only Nginx's path prefix is unknown, so the pages link to the app's files through <base>.
// Links are checked when a list is saved; the video one is checked again because it's an href.
function pictureHtml(row: Row) {
  const src = row.picture || (row.video ? youTubeThumbnail(row.video) ?? "" : "");
  const img = src
    ? `<img class="step-picture" src="${escapeHtml(src)}" alt="${escapeHtml(row.text)}" referrerpolicy="no-referrer">`
    : "";
  if (!/^https:\/\//i.test(row.video)) return img;
  const href = escapeHtml(row.video);
  return img
    ? `<a class="video-picture" href="${href}" target="_blank" rel="noopener noreferrer" title="Play the video">${img}<span class="video-badge" aria-hidden="true">▶</span></a>`
    : `<a class="video-link" href="${href}" target="_blank" rel="noopener noreferrer">▶ Play the video</a>`;
}

function rowHtml(row: Row, index: number, def: ViewDef) {
  const inside = pictureHtml(row) + (row.text ? `<p class="step-text">${escapeHtml(row.text)}</p>` : "");
  if (def.checkboxes) {
    return `<li class="step chore"><label><input type="checkbox" data-row="${index}"><span class="chore-body">${inside}</span></label></li>`;
  }
  return `<li class="step" data-row="${index}">${inside}</li>`;
}

function page(title: string, base: string, body: string, data = "") {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <base href="${escapeHtml(base)}">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="samples/star.svg">
  <link rel="stylesheet" href="view.css">
  <link rel="stylesheet" href="share.css">
</head>
<body class="shared"${data}>
${body}
  <script type="module" src="build/share.js"></script>
</body>
</html>
`;
}

// key names this share in the phone's storage, for remembering ticks and the current step.
export function sharePage(list: List, def: ViewDef, { base, key }: { base: string; key: string }) {
  const rows = list.rows.filter((row) => row.picture || row.video || row.text);
  const items = rows.length
    ? `<ol class="schedule shared-rows" id="rows">${rows.map((row, i) => rowHtml(row, i, def)).join("")}</ol>`
    : `<p class="hint">This list has no rows yet.</p>`;
  const tools = def.template === "steps" && rows.length
    ? `<nav class="np-nav" id="np-nav" hidden>
    <button type="button" id="np-back">◀ Back</button>
    <span id="np-count" aria-live="polite"></span>
    <button type="button" id="np-next" class="primary">Next ▶</button>
  </nav>`
    : def.checkboxes && rows.length
      ? `<p class="chore-tools"><button type="button" id="chore-clear">Clear ticks</button></p>`
      : "";
  const body = `  <header class="view-top"><h1>${escapeHtml(list.name)}</h1></header>
  <main>
  ${items}
  ${tools}
  </main>`;
  const data = ` data-template="${escapeHtml(def.template)}" data-key="${escapeHtml(key)}"`;
  return page(`${list.name} - JoeSchedule`, base, body, data);
}

export function notFoundPage(base: string) {
  return page("Link not found - JoeSchedule", base, `  <header class="view-top"><h1>This link isn't working</h1></header>
  <main><p class="hint">It may have been turned off, or the list was deleted. Ask the person who sent it for a new one.</p></main>`);
}
