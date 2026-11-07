// Video search by reading YouTube's results page, the same way picture-search.ts reads Bing's.
// YouTube's terms don't allow this either, so it can stop working whenever YouTube changes its
// page. Everything that depends on the page's layout is in this file. The official way is the
// YouTube Data API, which needs a key and allows about 100 searches a day for free.
import { WEB_LINK } from "../shared/links.ts";

export type VideoResult = { picture: string; video: string; text: string };

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  // Restricted Mode, YouTube's safe search, since these lists are mostly for kids.
  Cookie: "PREF=f2=8000000",
};

const VIDEO_ID = /^[\w-]{11}$/;
const MAX_TEXT = 200;

type Renderer = { videoId?: unknown; title?: { runs?: { text?: unknown }[]; simpleText?: unknown } };

// The page holds its results as JSON in `var ytInitialData = {...};`. Each video is a
// "videoRenderer" somewhere inside it. Ads, channels, playlists and Shorts shelves are skipped.
export function parseYouTubeResults(html: string): VideoResult[] {
  const json = html.match(/var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s)?.[1];
  if (!json) return [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const results: VideoResult[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const renderer = (node as { videoRenderer?: Renderer }).videoRenderer;
    if (renderer) {
      const id = renderer.videoId;
      const title = renderer.title?.runs?.map((run) => run.text).join("") ?? renderer.title?.simpleText;
      if (typeof id === "string" && VIDEO_ID.test(id) && !seen.has(id)) {
        seen.add(id);
        results.push({
          picture: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          video: `https://www.youtube.com/watch?v=${id}`,
          text: typeof title === "string" ? title.trim().slice(0, MAX_TEXT) : "",
        });
      }
      return;
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(data);
  return results.filter((result) => WEB_LINK.test(result.video));
}

export type FetchText = (url: string) => Promise<string>;

async function fetchText(url: string) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  return response.text();
}

// One page only, about 20 videos. More would need YouTube's own scrolling address, which is
// far more fragile than the page itself, so better words are the way to find others.
export async function searchVideos(words: string, getText: FetchText = fetchText) {
  const html = await getText(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`);
  // Without this the page has changed, or is a consent or robot check, not "no videos".
  if (!/var ytInitialData\s*=/.test(html)) throw new Error("YouTube's page had no results data");
  return { results: parseYouTubeResults(html), hasMore: false };
}
