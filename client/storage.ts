// All saving and loading goes through here. Paths are relative because Nginx
// serves the app under a path prefix on the HP.
import type { List, ListInput, ListSummary, Row, VideoInfo } from "../shared/types.ts";

// The body is sent as JSON, except a picture (a Blob), which is sent as it is.
async function request<T>(path: string, method = "GET", body?: object): Promise<T> {
  const isPicture = body instanceof Blob;
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": isPicture ? body.type || "application/octet-stream" : "application/json" } : undefined,
    body: isPicture ? body : body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

export const allLists = () => request<ListSummary[]>("api/lists");
export const getList = (id: string) => request<List>(`api/lists/${id}`);
export const createList = (list: ListInput) => request<List>("api/lists", "POST", list);
export const updateList = (id: string, list: ListInput) => request<List>(`api/lists/${id}`, "PUT", list);
export const deleteList = (id: string) => request<void>(`api/lists/${id}`, "DELETE");
// Saves a pasted or chosen picture and returns the address a row points at.
export const savePicture = (picture: Blob) =>
  request<{ picture: string }>("api/pictures", "POST", picture);
export type SearchPage = { page: number; results: { picture: string }[]; hasMore: boolean };
export const searchPictures = (words: string, page: number) =>
  request<SearchPage>(`api/picture-search?q=${encodeURIComponent(words)}&page=${page}`);
// YouTube videos, each with its picture and title. Always one page.
export const searchVideos = (words: string) =>
  request<{ page: number; results: Row[]; hasMore: boolean }>(`api/video-search?q=${encodeURIComponent(words)}`);
// Saves a copy of a search result's picture and returns the address a row points at.
export const copySearchPicture = (link: string) =>
  request<{ picture: string }>("api/pictures/from-search", "POST", { link });
// Whether the AI button gets real answers or practice ones.
// Who's logged in, for the profile button.
export const me = () => request<{ name: string; initials: string; real: boolean }>("api/me");
export const aiInfo = () => request<{ real: boolean }>("api/ask-ai");
// The AI button's rows, each with the first Bing picture for its step and the words it searched.
export const askAi = (ask: string) =>
  request<{ name: string; rows: (Row & { search: string })[] }>("api/ask-ai", "POST", { ask });
// A read-only link to a list, shown with one of the view definitions in shared/views.ts.
export const createShare = (id: string, view: string) =>
  request<{ code: string; view: string; link: string }>(`api/lists/${id}/shares`, "POST", { view });
// Contacts a link can be sent to, by name, and sending one a new link through MailGateway.
export const contacts = () => request<{ available: boolean; contacts: string[]; error?: string }>("api/contacts");
export const sendList = (id: string, view: string, to: string) =>
  request<{ code: string; link: string; to: string }>(`api/lists/${id}/send`, "POST", { view, to });
export const videoInfo = (link: string) => request<VideoInfo>(`api/video-info?link=${encodeURIComponent(link)}`);
