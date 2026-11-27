// The view page: one saved list, shown as a list or as cards, ready to print.
import type { List } from "../shared/types.ts";
import { VIEW_DEFS } from "../shared/views.ts";
import { el } from "./dom.ts";
import { setUpPlayer, videoPicture } from "./player.ts";
import { qrCode } from "./qr.ts";
import * as storage from "./storage.ts";
import { withoutBlanks } from "./list-edit.ts";

type Style = "list" | "cards";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const params = new URLSearchParams(location.search);
let style: Style = params.get("style") === "cards" ? "cards" : "list";
let list: List | null = null;

function render() {
  if (!list) return;
  $("view-list").setAttribute("aria-pressed", String(style === "list"));
  $("view-cards").setAttribute("aria-pressed", String(style === "cards"));
  const rows = withoutBlanks(list.rows);
  const body = $("view-body");
  body.className = style === "cards" ? "cards" : "schedule";

  if (rows.length === 0) {
    body.replaceChildren(el("p", { class: "hint" }, "This list has no rows yet."));
    return;
  }
  body.replaceChildren(...rows.map((row) => style === "cards"
    ? el("div", { class: "card" },
      videoPicture(row, "card-picture"),
      el("p", { class: "card-text" }, row.text))
    : el("div", { class: "step" },
      row.picture ? videoPicture(row, "step-picture") : null,
      row.text ? el("p", { class: "step-text" }, row.text) : null)));
}

// Keeps the style in the address, so a reload or a copied link shows the same view.
function setStyle(next: Style) {
  style = next;
  params.set("style", next);
  history.replaceState(null, "", `?${params}`);
  render();
}

$("view-list").addEventListener("click", () => setStyle("list"));
$("view-cards").addEventListener("click", () => setStyle("cards"));
$("print").addEventListener("click", () => window.print());

// A QR code of this page's address, so a phone camera can open the same list and style.
const phone = $("phone") as HTMLDialogElement;
$("open-on-phone").addEventListener("click", () => {
  $("phone-code").replaceChildren(qrCode(location.href, "QR code that opens this list"));
  $("phone-address").textContent = location.href;
  phone.showModal();
});
$("phone-close").addEventListener("click", () => phone.close());
phone.addEventListener("click", (event) => {
  if (event.target === phone) phone.close();
});
setUpPlayer();

const id = params.get("list") ?? "";

// Share link: a read-only /s/<code> link showing this list with one of the view definitions.
const shareBox = $("share-box") as HTMLDialogElement;
const shareView = $("share-view") as HTMLSelectElement;
shareView.replaceChildren(...VIEW_DEFS.map((def) => el("option", { value: def.name }, `${def.label} (${def.name})`)));
const sharePreview = () => $("share-preview").setAttribute("href", `v/${id}/${shareView.value}`);
const shareReset = () => {
  $("share-result").hidden = true;
  $("share-error").hidden = true;
  sharePreview();
};
shareView.addEventListener("change", shareReset);
$("share").addEventListener("click", () => {
  shareReset();
  shareBox.showModal();
});
$("share-close").addEventListener("click", () => shareBox.close());
$("share-make").addEventListener("click", async () => {
  try {
    const { link } = await storage.createShare(id, shareView.value);
    const address = new URL(link, location.href).href;
    $("share-link").textContent = address;
    $("share-code").replaceChildren(qrCode(address, "QR code that opens the shared link"));
    $("share-result").hidden = false;
    $("share-error").hidden = true;
  } catch (err) {
    $("share-error").textContent = (err as Error).message;
    $("share-error").hidden = false;
  }
});
// Send to: only when MailGateway is set up. Asked once, when the box first opens.
let contactsAsked = false;
$("share").addEventListener("click", async () => {
  if (contactsAsked) return;
  contactsAsked = true;
  try {
    const { available, contacts } = await storage.contacts();
    if (!available || contacts.length === 0) return;
    $("send-to").replaceChildren(...contacts.map((name) => el("option", { value: name }, name)));
    $("send-row").hidden = false;
  } catch {
    // Sending is extra; the link still works without it.
  }
});
$("send").addEventListener("click", async () => {
  const button = $("send") as HTMLButtonElement;
  const to = ($("send-to") as HTMLSelectElement).value;
  button.disabled = true;
  try {
    await storage.sendList(id, shareView.value, to);
    $("send-note").textContent = `Sent to ${to}. It arrives as an email within a minute or so.`;
    $("share-error").hidden = true;
  } catch (err) {
    $("share-error").textContent = (err as Error).message;
    $("share-error").hidden = false;
  } finally {
    button.disabled = false;
  }
});
$("share-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("share-link").textContent ?? "");
  $("share-copy").textContent = "Copied";
  setTimeout(() => { $("share-copy").textContent = "Copy link"; }, 1500);
});
try {
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new Error("List not found");
  list = await storage.getList(id);
  document.title = `${list.name} - JoeSchedule`;
  $("view-name").textContent = list.name;
  render();
} catch (err) {
  $("view-name").textContent = "This list couldn't be opened";
  $("view-body").replaceChildren(el("p", { class: "hint" }, (err as Error).message));
}
