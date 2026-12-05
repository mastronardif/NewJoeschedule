// The owner's page for adding users. After someone pays, the owner adds them here and sends
// the email it writes, which has their setup link. Nothing is emailed by the app itself yet.
import type { UserSummary } from "../shared/types.ts";
import * as storage from "./storage.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// A date a year from today, as the date box wants it.
function yearFrom(start = new Date()) {
  const date = new Date(start);
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString().slice(0, 10);

function message(text: string, error = false) {
  $("add-message").textContent = text;
  $("add-message").classList.toggle("error", error);
}

let setupLink = "";

// The email for a new user, or a new link for someone who's lost theirs.
function showSetup(name: string, email: string, link: string, fresh: boolean) {
  setupLink = link;
  const first = name.split(/\s+/)[0];
  const subject = fresh ? "Your JoeSchedule account" : "Your new JoeSchedule setup link";
  const letter = [
    `Hi ${first},`,
    "",
    fresh
      ? "Thank you for subscribing to JoeSchedule! Your account is ready."
      : "Here's a new link to set your JoeSchedule password.",
    "",
    "Open this link to pick your password. It works once, for the next 7 days:",
    link,
    "",
    `After that, sign in with your email (${email}) and your password.`,
    "",
    "Joe Schedule",
  ].join("\n");
  $("setup-title").textContent = `Send this to ${name} at ${email}:`;
  $<HTMLTextAreaElement>("setup-letter").value = letter;
  $<HTMLAnchorElement>("setup-mail").href =
    `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(letter)}`;
  $("setup").hidden = false;
  $("setup").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function copy(text: string, button: HTMLElement) {
  await navigator.clipboard.writeText(text);
  const was = button.textContent;
  button.textContent = "Copied ✓";
  setTimeout(() => { button.textContent = was; }, 1500);
}

$("setup-copy").addEventListener("click", (event) =>
  copy($<HTMLTextAreaElement>("setup-letter").value, event.currentTarget as HTMLElement));
$("setup-copy-link").addEventListener("click", (event) => copy(setupLink, event.currentTarget as HTMLElement));

function cell(...children: (Node | string)[]) {
  const td = document.createElement("td");
  td.append(...children);
  return td;
}

function tag(text: string, kind = "") {
  const span = document.createElement("span");
  span.className = `tag ${kind}`;
  span.textContent = text;
  return span;
}

function button(text: string, title: string, onclick: () => void) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "small";
  b.textContent = text;
  b.title = title;
  b.addEventListener("click", onclick);
  return b;
}

async function showUsers() {
  const users = await storage.users();
  $("users").replaceChildren(...users.map((user: UserSummary) => {
    const tr = document.createElement("tr");
    const paid = user.admin
      ? tag("Owner", "ok")
      : !user.paidUntil
        ? tag("Not set")
        : tag(user.paidUntil, user.paidUntil >= today() ? "ok" : "late");
    tr.append(
      cell(user.name),
      cell(user.email),
      cell(user.hasPassword ? tag("Active", "ok") : tag("Waiting for setup")),
      cell(paid),
      cell(String(user.listCount)),
      cell(
        button("New setup link", "Make a new link, for a lost link or a forgotten password", async () => {
          const { link } = await storage.newSetupLink(user.id);
          showSetup(user.name, user.email, link, !user.hasPassword);
        }),
        ...(user.admin ? [] : [button("+1 year", "They renewed: add a year to Paid until", async () => {
          // A year from when it runs out, or from today if it already has.
          const from = user.paidUntil && user.paidUntil > today() ? new Date(user.paidUntil) : new Date();
          await storage.setPaidUntil(user.id, yearFrom(from));
          await showUsers();
        }), button("Remove", "Remove this user and all their lists", async () => {
          if (!confirm(`Remove ${user.name} (${user.email})?\n\nTheir ${user.listCount} lists and shared links will be deleted. This can't be undone.`)) return;
          try {
            await storage.removeUser(user.id);
            message(`${user.name} was removed.`);
          } catch (err) {
            message((err as Error).message, true);
          }
          await showUsers();
        })]),
      ),
    );
    return tr;
  }));
}

$<HTMLInputElement>("add-paid").value = yearFrom();

$("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $<HTMLInputElement>("add-name").value.trim();
  const email = $<HTMLInputElement>("add-email").value.trim();
  const paidUntil = $<HTMLInputElement>("add-paid").value || null;
  message("Adding…");
  try {
    const { link } = await storage.addUser({ name, email, paidUntil });
    message(`${name} was added.`);
    showSetup(name, email, link, true);
    ($("add-form") as HTMLFormElement).reset();
    $<HTMLInputElement>("add-paid").value = yearFrom();
    await showUsers();
  } catch (err) {
    message((err as Error).message, true);
  }
});

storage.me().then((me) => {
  storage.watchUser(me.email);
  if (!me.admin) {
    document.querySelector("main")!.replaceChildren(Object.assign(document.createElement("p"), {
      className: "card",
      textContent: "Only the owner can add users.",
    }));
    return;
  }
  showUsers();
});
