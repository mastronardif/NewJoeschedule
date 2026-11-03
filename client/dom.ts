// Small helpers for building the page, shared by the editor and the view page.
import type { Row } from "../shared/types.ts";

// Builds elements with textContent only, so saved text can never become page markup.
export function el(tag: string, props: Record<string, unknown> = {}, ...children: (Node | string | null)[]) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value as string;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value as EventListener);
    else if (key in node) Reflect.set(node, key, value);
    else node.setAttribute(key, value as string);
  }
  node.append(...children.filter((child) => child !== null));
  return node;
}

export function picture(row: Row, className: string) {
  if (!row.picture) return el("span", { class: `${className} empty`, "aria-hidden": "true" });
  return el("img", {
    // Set before src, so other sites aren't told which page showed their picture.
    referrerPolicy: "no-referrer",
    src: row.picture,
    alt: row.text,
    class: className,
    draggable: false,
    onerror: (event: Event) => (event.target as Element).replaceWith(
      el("span", { class: `${className} missing`, title: `Couldn't load ${row.picture}` }, "Picture missing"),
    ),
  });
}
