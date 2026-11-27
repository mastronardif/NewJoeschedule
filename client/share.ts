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
