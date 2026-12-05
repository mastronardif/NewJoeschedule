// The sign-in page. With ?invite=<token> it's a setup link instead: the new user picks a
// password, which signs them in.
import * as storage from "./storage.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);

// Only back to one of this app's own pages, never to another site.
const next = params.get("next") ?? "";
const after = /^[a-z-]+\.html(\?[\w=&%-]*)?$/.test(next) ? next : "./";

function show(id: string, text: string, error = true) {
  $(id).textContent = text;
  $(id).classList.toggle("error", error);
}

const token = params.get("invite");
if (token) {
  const form = $<HTMLFormElement>("setup-form");
  form.hidden = false;
  storage.invite(token).then(({ name, email }) => {
    $("setup-title").textContent = `Welcome, ${name}`;
    $("setup-email").textContent = email;
    $<HTMLInputElement>("setup-username").value = email;
    $("setup-password").focus();
  }).catch((err: Error) => {
    show("setup-message", err.message);
    for (const input of form.querySelectorAll("input, button")) (input as HTMLInputElement).disabled = true;
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = $<HTMLInputElement>("setup-password").value;
    if (password !== $<HTMLInputElement>("setup-again").value) {
      show("setup-message", "The two passwords don't match");
      return;
    }
    show("setup-message", "Saving…", false);
    try {
      await storage.setPassword(token, password);
      location.href = "./";
    } catch (err) {
      show("setup-message", (err as Error).message);
    }
  });
} else {
  const form = $<HTMLFormElement>("login-form");
  form.hidden = false;
  $("login-email").focus();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    show("login-message", "Signing in…", false);
    try {
      await storage.login($<HTMLInputElement>("login-email").value, $<HTMLInputElement>("login-password").value);
      location.href = after;
    } catch (err) {
      show("login-message", (err as Error).message);
    }
  });
}
