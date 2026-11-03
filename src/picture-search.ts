// Picture search by reading Bing's image results page, as the old site did with Yahoo.
// Bing has no supported way to do this, and its terms don't allow it, so it can stop working
// whenever Bing changes its page. Everything that depends on the page's layout is in this file.
import { MAX_PICTURE_BYTES } from "../shared/links.ts";

export const RESULTS_PER_PAGE = 30;

export type SearchResult = { picture: string };

// Bing serves its thumbnails from these hosts. The server only ever fetches pictures from them,
// so a search result can't make it fetch anything else, such as a device on the home network.
const THUMBNAIL_HOST = /^((ts|tse)\d*\.mm\.bing\.net|th\.bing\.com)$/;

export function isBingThumbnail(link: string) {
  try {
    const url = new URL(link);
    return url.protocol === "https:" && THUMBNAIL_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

const decodeEntities = (text: string) => text
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&amp;/g, "&");

// Each result is an element with an m="{...}" attribute holding JSON. turl is Bing's thumbnail.
export function parseBingResults(html: string) {
  const thumbnails: string[] = [];
  for (const [, attribute] of html.matchAll(/\sm="(\{[^"]*\})"/g)) {
    try {
      const { turl } = JSON.parse(decodeEntities(attribute)) as { turl?: unknown };
      if (typeof turl === "string" && isBingThumbnail(turl) && !thumbnails.includes(turl)) thumbnails.push(turl);
    } catch {
      // Skip anything that isn't a result.
    }
  }
  return thumbnails;
}

export type FetchText = (url: string) => Promise<string>;

async function fetchText(url: string) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Bing answered ${response.status}`);
  return response.text();
}

// Bing sends about 100 pictures per request and often ignores where it was asked to start.
// So the pictures found for some words are kept for a while and paged through here, and
// Bing is only asked for more once a page goes past them. Pictures already found are skipped,
// and when Bing has nothing new the search is finished.
type Found = { thumbnails: string[]; finished: boolean; at: number };
const found = new Map<string, Found>();
const KEEP_FOR_MS = 30 * 60 * 1000;
const KEEP_AT_MOST = 50;

function cached(words: string, now: number) {
  const entry = found.get(words);
  if (entry && now - entry.at < KEEP_FOR_MS) return entry;
  // Forget old searches, oldest first, so this can't grow without limit.
  found.delete(words);
  while (found.size >= KEEP_AT_MOST) found.delete(found.keys().next().value as string);
  const fresh: Found = { thumbnails: [], finished: false, at: now };
  found.set(words, fresh);
  return fresh;
}

export function forgetSearches() {
  found.clear();
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Pages start at 1.
export async function searchPictures(words: string, page: number, getText: FetchText = fetchText, pauseMs = 400) {
  const entry = cached(words.toLowerCase(), Date.now());
  const needed = page * RESULTS_PER_PAGE + 1;
  const query = `q=${encodeURIComponent(words)}&adlt=strict`;
  // The first pictures come from the main results page, which answers reliably. More come
  // from the address Bing's page uses as you scroll, which often answers with nothing and
  // works a moment later, so an empty answer is tried twice more before the search is finished.
  let emptyAnswers = 0;
  while (!entry.finished && entry.thumbnails.length < needed) {
    const address = entry.thumbnails.length === 0 && emptyAnswers === 0
      ? `https://www.bing.com/images/search?${query}&first=1`
      : `https://www.bing.com/images/async?${query}&first=${entry.thumbnails.length + 1}&count=35&mmasync=1`;
    const fresh = parseBingResults(await getText(address)).filter((link) => !entry.thumbnails.includes(link));
    if (fresh.length === 0) {
      emptyAnswers += 1;
      if (emptyAnswers >= 3) entry.finished = true;
      else await pause(pauseMs);
    } else {
      emptyAnswers = 0;
      entry.thumbnails.push(...fresh);
    }
  }
  const start = (page - 1) * RESULTS_PER_PAGE;
  const results: SearchResult[] = entry.thumbnails
    .slice(start, start + RESULTS_PER_PAGE)
    .map((picture) => ({ picture }));
  return { results, hasMore: entry.thumbnails.length > start + RESULTS_PER_PAGE };
}

export type FetchBytes = (url: string) => Promise<Buffer>;

// Downloads one Bing thumbnail so a list can keep its own copy. Redirects are refused, so the
// download can't be sent somewhere other than Bing.
export async function fetchThumbnail(url: string) {
  const response = await fetch(url, { headers: HEADERS, redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Bing answered ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_PICTURE_BYTES) throw new Error("That picture is too large");
  return data;
}
