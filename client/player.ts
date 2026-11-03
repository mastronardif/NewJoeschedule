// The video player that opens over the page. The page needs the #player dialog markup.
import { embedAddress, isVideoFile } from "../shared/links.ts";
import type { Row } from "../shared/types.ts";
import { el, picture } from "./dom.ts";

const $ = (id: string) => document.getElementById(id) as HTMLElement;

// Plays a video over the page. Links from sites without a player open in a new tab instead.
export function playVideo(link: string) {
  const embed = embedAddress(link);
  if (!embed && !isVideoFile(link)) {
    window.open(link, "_blank", "noopener,noreferrer");
    return;
  }
  $("player-open").setAttribute("href", link);
  $("player-body").replaceChildren(embed
    ? el("iframe", {
      // YouTube refuses to play embeds that don't say which site they're on.
      referrerPolicy: "strict-origin-when-cross-origin",
      src: embed,
      title: "Video player",
      allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
      allowFullscreen: true,
    })
    : el("video", { src: link, controls: true, autoplay: true }));
  ($("player") as HTMLDialogElement).showModal();
}

export const playLabel = (row: Row) => `Play the video for ${row.text || "this row"}`;

// A row's picture that plays its video when clicked. Rows without a video get the plain picture.
export function videoPicture(row: Row, className: string) {
  if (!row.video) return picture(row, className);
  return el("button", {
    type: "button",
    class: "video-picture",
    title: "Play the video",
    "aria-label": playLabel(row),
    onclick: () => playVideo(row.video),
  }, picture(row, className), el("span", { class: "video-badge", "aria-hidden": "true" }, "▶"));
}

export function setUpPlayer() {
  const player = $("player") as HTMLDialogElement;
  $("player-close").addEventListener("click", () => player.close());
  // Clicking the dark area around the player closes it too.
  player.addEventListener("click", (event) => {
    if (event.target === player) player.close();
  });
  // Removing the player is what stops the video.
  player.addEventListener("close", () => $("player-body").replaceChildren());
}
