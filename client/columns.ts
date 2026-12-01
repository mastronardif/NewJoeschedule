// Drag bars between the three columns, like the old site's frames. Drag a bar, or focus it and
// use the arrow keys, to change the widths; double-click it to go back to the normal widths.
// The Select column can also be tucked away to a narrow strip. All of it is remembered in this
// browser only.

export const MIN = { select: 170, source: 220, list: 320 };
export const COLLAPSED = 44;
export const BAR = 12;

export type Widths = { select: number; source: number };

// Keeps every column at least its smallest width inside `total`, the width the columns share
// (bars not counted). The List column takes whatever is left. On a screen too small for all
// three minimums, Select and Source give way first.
export function clampWidths(widths: Widths, total: number, collapsed: boolean): Widths {
  const select = collapsed ? COLLAPSED : Math.max(MIN.select, Math.min(widths.select, total - MIN.source - MIN.list));
  const source = Math.max(MIN.source, Math.min(widths.source, total - select - MIN.list));
  return { select: Math.round(select), source: Math.round(source) };
}

const STORE = "joeschedule:columns";
type Saved = { widths: Widths | null; collapsed: boolean };

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "") as Partial<Saved>;
    const widths = saved.widths && Number.isFinite(saved.widths.select) && Number.isFinite(saved.widths.source)
      ? saved.widths
      : null;
    return { widths, collapsed: saved.collapsed === true };
  } catch {
    return { widths: null, collapsed: false };
  }
}

function save(saved: Saved) {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private browsing: the bars still work, the widths just aren't remembered.
  }
}

// The columns' normal widths, as in the stylesheet before any dragging.
const NORMAL = `minmax(${MIN.select}px, 1fr) ${BAR}px minmax(260px, 1.6fr) ${BAR}px minmax(380px, 2fr)`;

export function setUpColumns(grid: HTMLElement, bars: [HTMLElement, HTMLElement], collapseButton: HTMLButtonElement) {
  const state = load();
  const columns = () => [...grid.children].filter((child) => child.classList.contains("column")) as HTMLElement[];
  // The width the three columns share: the grid's inside width, less its two bars.
  const shared = () => {
    const style = getComputedStyle(grid);
    return grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - BAR * 2;
  };

  function apply() {
    grid.classList.toggle("select-collapsed", state.collapsed);
    collapseButton.textContent = state.collapsed ? "»" : "«";
    collapseButton.title = state.collapsed ? "Show the Select column" : "Tuck the Select column away";
    collapseButton.setAttribute("aria-expanded", String(!state.collapsed));
    if (!state.widths) {
      grid.style.gridTemplateColumns = state.collapsed
        ? `${COLLAPSED}px ${BAR}px minmax(260px, 1.6fr) ${BAR}px minmax(380px, 2fr)`
        : NORMAL;
      return;
    }
    const { select, source } = clampWidths(state.widths, shared(), state.collapsed);
    grid.style.gridTemplateColumns = `${select}px ${BAR}px ${source}px ${BAR}px minmax(${MIN.list}px, 1fr)`;
  }

  // Starts from the widths on screen, so the first drag doesn't jump.
  const current = (): Widths => {
    const [select, source] = columns();
    return { select: select.getBoundingClientRect().width, source: source.getBoundingClientRect().width };
  };

  function resize(bar: 0 | 1, by: number, from: Widths) {
    const next = { ...from };
    if (bar === 0) {
      // A tucked-away Select column comes back once it's dragged out a little way.
      if (state.collapsed) {
        if (by < 30) return;
        state.collapsed = false;
      }
      // Widening Select narrows Source, so List stays put.
      next.select = from.select + by;
      next.source = from.source - by;
    } else {
      next.source = from.source + by;
    }
    state.widths = clampWidths(next, shared(), state.collapsed);
    apply();
  }

  bars.forEach((bar, index) => {
    const which = index as 0 | 1;
    bar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const from = current();
      bar.setPointerCapture(event.pointerId);
      grid.classList.add("resizing");
      const move = (moved: PointerEvent) => resize(which, moved.clientX - startX, from);
      const stop = () => {
        bar.removeEventListener("pointermove", move);
        grid.classList.remove("resizing");
        save(state);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", stop, { once: true });
      bar.addEventListener("pointercancel", stop, { once: true });
    });
    bar.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 80 : 20;
      const by = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      if (!by) return;
      event.preventDefault();
      resize(which, by, current());
      save(state);
    });
    bar.addEventListener("dblclick", () => {
      state.widths = null;
      state.collapsed = false;
      apply();
      save(state);
    });
  });

  collapseButton.addEventListener("click", () => {
    state.collapsed = !state.collapsed;
    apply();
    save(state);
  });

  // A narrower window can squeeze the saved widths; they're clamped again to fit.
  window.addEventListener("resize", apply);
  apply();

  // Back to the normal widths, with Select showing: what double-clicking a bar does.
  return function reset() {
    state.widths = null;
    state.collapsed = false;
    apply();
    save(state);
  };
}
