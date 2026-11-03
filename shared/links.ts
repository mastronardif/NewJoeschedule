// Which links a row accepts, checked by the page when you paste and by the server when you save.
// Only https, because browsers won't load http pictures into an https page.
export const WEB_LINK = /^https:\/\/\S+$/i;

// Sample pictures, by name only, so a path can't climb out of samples/.
export const SAMPLE_PICTURE = /^samples\/[a-z0-9-]+\.svg$/;

// A picture saved in the database by pasting or uploading it.
export const SAVED_PICTURE = /^pictures\/[1-9]\d{0,17}$/;

export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

export const isPictureLink = (value: string) =>
  SAMPLE_PICTURE.test(value) || SAVED_PICTURE.test(value) || WEB_LINK.test(value);

export function youTubeId(link: string) {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be"
    ? url.pathname.slice(1).split("/")[0]
    : host === "youtube.com"
      ? url.searchParams.get("v") ?? url.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/)?.[2]
      : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

// YouTube serves every video's thumbnail at a fixed address.
export function youTubeThumbnail(link: string) {
  const id = youTubeId(link);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

export function vimeoId(link: string) {
  if (!WEB_LINK.test(link)) return null;
  const url = new URL(link);
  if (!/^(www\.)?vimeo\.com$/.test(url.hostname)) return null;
  return url.pathname.match(/^\/(\d+)(\/|$)/)?.[1] ?? null;
}

// A link the browser can play by itself in a <video> element.
export const isVideoFile = (link: string) => WEB_LINK.test(link) && /\.(mp4|webm|mov)(\?|#|$)/i.test(link);

// The player address for playing a video inside the page, or null if the site has none we know.
// youtube-nocookie.com is YouTube's privacy-enhanced player.
export function embedAddress(link: string) {
  const youTube = youTubeId(link);
  if (youTube) return `https://www.youtube-nocookie.com/embed/${youTube}?autoplay=1`;
  const vimeo = vimeoId(link);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo}?autoplay=1`;
  return null;
}

// Only a guess, for links dropped on a row: these go in the video slot instead of the picture.
export const looksLikeVideo = (link: string) =>
  /^https:\/\/([^/]+\.)?(youtube\.com|youtu\.be|vimeo\.com)\//i.test(link) || isVideoFile(link);
