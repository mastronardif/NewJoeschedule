// All saving and loading goes through here. Paths are relative because Nginx
// serves the app under a path prefix on the HP.
import type { List, ListInput, ListSummary } from "../shared/types.ts";

async function request<T>(path: string, method = "GET", body?: ListInput): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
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
