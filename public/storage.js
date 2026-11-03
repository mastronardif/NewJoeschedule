// All saving and loading goes through here. Paths are relative because Nginx
// serves the app under a path prefix on the HP.
async function request(path, method = "GET", body) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

export const allLists = () => request("api/lists");
export const getList = (id) => request(`api/lists/${id}`);
export const createList = (list) => request("api/lists", "POST", list);
export const updateList = (id, list) => request(`api/lists/${id}`, "PUT", list);
export const deleteList = (id) => request(`api/lists/${id}`, "DELETE");
