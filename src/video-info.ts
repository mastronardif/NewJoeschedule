// Looks up a video's title and picture through the site's oEmbed address. Only these
// fixed addresses are ever fetched, so a pasted link can't make the server fetch anything else.
import { WEB_LINK, youTubeThumbnail } from "../shared/links.ts";
import type { VideoInfo } from "../shared/types.ts";

const PROVIDERS = [
  { host: /^((www|m|music)\.)?youtube\.com$|^youtu\.be$/, endpoint: "https://www.youtube.com/oembed" },
  { host: /^(www\.)?vimeo\.com$/, endpoint: "https://vimeo.com/api/oembed.json" },
];

export type FetchJson = (url: string) => Promise<unknown>;

async function fetchJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`oEmbed answered ${response.status}`);
  return response.json();
}

function oEmbedAddress(link: string) {
  if (!WEB_LINK.test(link)) return null;
  const { hostname } = new URL(link);
  const provider = PROVIDERS.find(({ host }) => host.test(hostname));
  return provider ? `${provider.endpoint}?format=json&url=${encodeURIComponent(link)}` : null;
}

// Null for links from other sites. If the lookup fails, YouTube links still get their thumbnail.
export async function videoInfo(link: string, getJson: FetchJson = fetchJson): Promise<VideoInfo | null> {
  const address = oEmbedAddress(link);
  if (!address) return null;
  const thumbnail = youTubeThumbnail(link) ?? "";
  try {
    const data = (await getJson(address)) as { title?: unknown; thumbnail_url?: unknown };
    const title = typeof data.title === "string" ? data.title.trim().slice(0, 2000) : "";
    const reported = typeof data.thumbnail_url === "string" && WEB_LINK.test(data.thumbnail_url)
      ? data.thumbnail_url
      : "";
    return { title, picture: thumbnail || reported };
  } catch {
    return { title: "", picture: thumbnail };
  }
}
