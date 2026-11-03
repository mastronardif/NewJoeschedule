// The view page: one saved list, shown as a list or as cards, ready to print.
import type { List } from "../shared/types.ts";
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
