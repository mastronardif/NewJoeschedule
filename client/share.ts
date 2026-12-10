// The moving parts of a shared page (src/share-page.ts builds the rest on the server):
// Next/Back for the "steps" template, and tick boxes for definitions with checkboxes.
// Ticks and the current step are kept in this phone's browser only, never sent back.
const body = document.body;
const key = `joeschedule:${body.dataset.key ?? ""}`;
const rows = [...document.querySelectorAll<HTMLElement>("#rows > .step")];

function load<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(`${key}:${name}`) ?? "") as T;
  } catch {
    return fallback;
  }
}
function save(name: string, value: unknown) {
  try {
    localStorage.setItem(`${key}:${name}`, JSON.stringify(value));
  } catch {
    // Private browsing: it still works, it just won't remember.
  }
}

// A picture that won't load says so, like the rest of the app. Some fail before this runs.
function markMissing(img: HTMLImageElement) {
  const span = document.createElement("span");
  span.className = "step-picture missing";
  span.textContent = "Picture missing";
  img.replaceWith(span);
}
for (const img of document.querySelectorAll<HTMLImageElement>("img.step-picture")) {
  if (img.complete && img.naturalWidth === 0) markMissing(img);
  else img.addEventListener("error", () => markMissing(img));
}

if (body.dataset.template === "steps" && rows.length) {
  const back = document.getElementById("np-back") as HTMLButtonElement;
  const next = document.getElementById("np-next") as HTMLButtonElement;
  const count = document.getElementById("np-count") as HTMLElement;
  let at = Math.min(Math.max(Number(load("step", 0)) || 0, 0), rows.length - 1);

  const show = (index: number) => {
    at = Math.min(Math.max(index, 0), rows.length - 1);
    rows.forEach((row, i) => row.classList.toggle("current", i === at));
    count.textContent = `${at + 1} of ${rows.length}`;
    back.disabled = at === 0;
    next.disabled = at === rows.length - 1;
    next.textContent = at === rows.length - 1 ? "All done ✓" : "Next ▶";
    save("step", at);
  };
  back.addEventListener("click", () => show(at - 1));
  next.addEventListener("click", () => show(at + 1));
  document.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") show(at + 1);
    if (event.key === "ArrowLeft") show(at - 1);
  });
  // Swiping left goes forward, as in a photo album.
  let startX: number | null = null;
  document.addEventListener("touchstart", (event) => { startX = event.touches[0].clientX; }, { passive: true });
  document.addEventListener("touchend", (event) => {
    if (startX === null) return;
    const moved = event.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(moved) > 60) show(at + (moved < 0 ? 1 : -1));
  });

  body.classList.add("np-on");
  (document.getElementById("np-nav") as HTMLElement).hidden = false;
  show(at);
}

// Shared links work offline once opened: the service worker saves the page and its pictures.
// It needs a real https certificate (or localhost); elsewhere the page just works online.
if (body.dataset.offline === "yes" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { scope: "s/" })
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      const urls = [
        location.href.split("#")[0],
        ...[...document.querySelectorAll<HTMLImageElement>("img")].map((img) => img.src),
        ...[...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet], link[rel=apple-touch-icon]")].map((link) => link.href),
        ...[...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((script) => script.src),
      ].filter((url) => /^https?:/.test(url));
      registration.active?.postMessage({ type: "keep", urls });
    })
    .catch(() => {
      // No service worker (a self-signed certificate, private browsing): online only.
    });
}

// A short tip for keeping this schedule on the phone. Android offers its own Install button;
// iPhones only have Share → Add to Home Screen, so the tip says that. Hidden once it's installed.
const tip = document.getElementById("install-tip");
const installed = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
if (tip && !installed) {
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (iPhone) {
    tip.textContent = "To keep this schedule on your phone, tap Share, then Add to Home Screen.";
    tip.hidden = false;
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    const prompt = event as Event & { prompt(): Promise<void> };
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Add to home screen";
    button.addEventListener("click", () => {
      prompt.prompt().catch(() => {});
      tip.hidden = true;
    });
    tip.replaceChildren("Keep this schedule on your phone: ", button);
    tip.hidden = false;
  });
}

const boxes = [...document.querySelectorAll<HTMLInputElement>("#rows input[type=checkbox]")];
if (boxes.length) {
  const ticked = new Set(load<number[]>("ticks", []));
  const update = () => {
    for (const box of boxes) box.closest(".step")?.classList.toggle("done", box.checked);
    save("ticks", boxes.filter((box) => box.checked).map((box) => Number(box.dataset.row)));
  };
  for (const box of boxes) {
    box.checked = ticked.has(Number(box.dataset.row));
    box.addEventListener("change", update);
  }
  document.getElementById("chore-clear")?.addEventListener("click", () => {
    for (const box of boxes) box.checked = false;
    update();
  });
  update();
}
