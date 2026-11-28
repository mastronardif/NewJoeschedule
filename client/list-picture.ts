// Draws a list as pictures, each row's picture with its text underneath, for sending by text
// message or saving to a phone's photos. One picture always pastes and sends correctly, which a
// list copied out of an email doesn't.
import type { Row } from "../shared/types.ts";

// Text messages blur very tall pictures, so long lists become several, at most this many rows each.
export const ROWS_PER_PICTURE = 8;

// Splits rows into as few pictures as possible, with the rows spread evenly between them,
// so 9 rows become 5 and 4 rather than 8 and 1.
export function splitRows<T>(rows: T[], most = ROWS_PER_PICTURE): T[][] {
  if (rows.length === 0) return [];
  const count = Math.ceil(rows.length / most);
  const size = Math.ceil(rows.length / count);
  const parts: T[][] = [];
  for (let start = 0; start < rows.length; start += size) parts.push(rows.slice(start, start + size));
  return parts;
}

// Breaks text into lines no wider than `width`, by words. A word too long for a line is broken
// by letters, so a long link can't run off the picture.
export function wrapText(text: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const tried = line ? `${line} ${word}` : word;
      if (measure(tried) <= width) {
        line = tried;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      let rest = word;
      while (measure(rest) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(rest.slice(0, cut)) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line) lines.push(line);
  }
  return lines;
}

// Sizes, in pixels. 1080 wide is what phones show full width without blurring.
const WIDTH = 1080;
const MARGIN = 40;
const CARD_PAD = 28;
const GAP = 28;
const INNER = WIDTH - MARGIN * 2 - CARD_PAD * 2;
const MAX_PICTURE_HEIGHT = 560;
const MISSING_HEIGHT = 200;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TITLE_FONT = `700 52px ${FONT}`;
const TEXT_FONT = `600 46px ${FONT}`;
const TITLE_LINE = 64;
const TEXT_LINE = 58;
const COLORS = { page: "#f4f5f2", card: "#ffffff", line: "#d8ddd8", ink: "#23302c", accent: "#1f6f5c", muted: "#5e6b66" };

// Loads a picture so the canvas may read it back. Other sites' pictures only load if the site
// allows that (Bing's and YouTube's do); any that don't are drawn as "Picture missing".
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    const timer = setTimeout(() => resolve(null), 10000);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    image.src = src;
  });
}

type Laid = { row: Row; image: HTMLImageElement | null; pictureHeight: number; pictureWidth: number; lines: string[] };

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

async function drawPart(title: string, rows: Row[]): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw pictures");

  ctx.font = TITLE_FONT;
  const titleLines = wrapText(title, WIDTH - MARGIN * 2, (text) => ctx.measureText(text).width);
  const images = await Promise.all(rows.map((row) => (row.picture ? loadImage(row.picture) : Promise.resolve(null))));
  ctx.font = TEXT_FONT;
  const laid: Laid[] = rows.map((row, index) => {
    const image = images[index];
    let pictureWidth = 0;
    let pictureHeight = 0;
    if (image) {
      // SVGs without a size report 0, so they get a square.
      const naturalWidth = image.naturalWidth || 300;
      const naturalHeight = image.naturalHeight || 300;
      const scale = Math.min(INNER / naturalWidth, MAX_PICTURE_HEIGHT / naturalHeight);
      pictureWidth = Math.round(naturalWidth * scale);
      pictureHeight = Math.round(naturalHeight * scale);
    } else if (row.picture) {
      pictureWidth = INNER;
      pictureHeight = MISSING_HEIGHT;
    }
    const lines = row.text ? wrapText(row.text, INNER, (text) => ctx.measureText(text).width) : [];
    return { row, image, pictureWidth, pictureHeight, lines };
  });

  const cardHeight = (item: Laid) => CARD_PAD * 2 + item.pictureHeight
    + (item.pictureHeight && item.lines.length ? 18 : 0) + item.lines.length * TEXT_LINE;
  const height = MARGIN + titleLines.length * TITLE_LINE + 20
    + laid.reduce((sum, item) => sum + cardHeight(item) + GAP, 0) - GAP + MARGIN;

  canvas.width = WIDTH;
  canvas.height = height;
  ctx.fillStyle = COLORS.page;
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  let y = MARGIN;
  ctx.font = TITLE_FONT;
  ctx.fillStyle = COLORS.accent;
  for (const line of titleLines) {
    ctx.fillText(line, WIDTH / 2, y);
    y += TITLE_LINE;
  }
  y += 20;

  for (const item of laid) {
    const h = cardHeight(item);
    roundRect(ctx, MARGIN, y, WIDTH - MARGIN * 2, h, 20);
    ctx.fillStyle = COLORS.card;
    ctx.fill();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.stroke();

    let inner = y + CARD_PAD;
    if (item.pictureHeight) {
      const x = (WIDTH - item.pictureWidth) / 2;
      if (item.image) {
        ctx.drawImage(item.image, x, inner, item.pictureWidth, item.pictureHeight);
      } else {
        roundRect(ctx, x, inner, item.pictureWidth, item.pictureHeight, 12);
        ctx.fillStyle = COLORS.page;
        ctx.fill();
        ctx.font = `500 34px ${FONT}`;
        ctx.fillStyle = COLORS.muted;
        ctx.fillText("Picture missing", WIDTH / 2, inner + item.pictureHeight / 2 - 17);
      }
      // A video's picture gets a play mark, so the reader knows there's a video in the app.
      if (item.row.video) {
        const cx = x + item.pictureWidth - 44;
        const cy = inner + item.pictureHeight - 44;
        ctx.beginPath();
        ctx.arc(cx, cy, 30, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.accent;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx - 9, cy - 14);
        ctx.lineTo(cx - 9, cy + 14);
        ctx.lineTo(cx + 15, cy);
        ctx.closePath();
        ctx.fillStyle = "#fff";
        ctx.fill();
      }
      inner += item.pictureHeight + (item.lines.length ? 18 : 0);
    }
    ctx.font = TEXT_FONT;
    ctx.fillStyle = COLORS.ink;
    for (const line of item.lines) {
      ctx.fillText(line, WIDTH / 2, inner + 4);
      inner += TEXT_LINE;
    }
    y += h + GAP;
  }

  // JPEG keeps a picture of photos near 1 MB, which text messages accept without shrinking much.
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => (blob ? resolve(blob) : reject(new Error("The picture couldn't be made"))),
    "image/jpeg",
    0.85,
  ));
}

// One picture per part of the list, titled "Name (1 of 2)" when there's more than one.
export async function drawListPictures(name: string, rows: Row[]): Promise<Blob[]> {
  const parts = splitRows(rows);
  const blobs: Blob[] = [];
  for (const [index, part] of parts.entries()) {
    const title = parts.length > 1 ? `${name} (${index + 1} of ${parts.length})` : name;
    blobs.push(await drawPart(title, part));
  }
  return blobs;
}
