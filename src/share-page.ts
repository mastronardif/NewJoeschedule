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

// A shared link can go on a phone's home screen as its own app, which opens that one schedule,
// even offline. The manifest names it, and the phone's own Add to Home Screen does the rest.
function installHtml(manifest: string, name: string) {
  return `
  <link rel="manifest" href="${escapeHtml(manifest)}">
  <meta name="theme-color" content="${THEME_COLOR}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="${escapeHtml(shortName(name))}">
  <link rel="apple-touch-icon" href="icons/star-180.png">`;
}

const THEME_COLOR = "#f4f5f2";

// Home screens show about 12 letters under an icon.
const shortName = (name: string) => (name.length > 12 ? `${name.slice(0, 11).trimEnd()}…` : name) || "JoeSchedule";

// The manifest for a shared link's page, served next to it at s/<code>/manifest.webmanifest.
// Its links are relative to the manifest, and the start page is the link itself, which also
// makes each shared link a separate app on the phone.
export function shareManifest(code: string, name: string) {
  return {
    name: name || "JoeSchedule",
    short_name: shortName(name),
    start_url: `../${code}`,
    scope: "../",
    display: "standalone",
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    icons: [
      { src: "../../icons/star-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "../../icons/star-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "../../icons/star-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

function page(title: string, base: string, body: string, data = "", head = "") {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex">
  <base href="${escapeHtml(base)}">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="samples/star.svg">
  <link rel="stylesheet" href="view.css">
  <link rel="stylesheet" href="share.css">${head}
</head>
<body class="shared"${data}>
${body}
  <script type="module" src="build/share.js"></script>
</body>
</html>
`;
}

// key names this share in the phone's storage, for remembering ticks and the current step.
// manifest is given for shared links only: an owner's preview isn't for home screens.
export function sharePage(list: List, def: ViewDef, { base, key, manifest }: { base: string; key: string; manifest?: string }) {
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
  ${manifest ? `<p class="install-tip" id="install-tip" hidden></p>` : ""}
  </main>`;
  const data = ` data-template="${escapeHtml(def.template)}" data-key="${escapeHtml(key)}"${manifest ? ' data-offline="yes"' : ""}`;
  return page(`${list.name} - JoeSchedule`, base, body, data, manifest ? installHtml(manifest, list.name) : "");
}

export function notFoundPage(base: string) {
  return page("Link not found - JoeSchedule", base, `  <header class="view-top"><h1>This link isn't working</h1></header>
  <main><p class="hint">It may have been turned off, or the list was deleted. Ask the person who sent it for a new one.</p></main>`);
}
