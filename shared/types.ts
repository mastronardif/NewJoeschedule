// The shape of a list, shared by the server and the page.
export type Row = {
  // A sample picture's path or an https:// link to a picture on another site.
  picture: string;
  // An https:// link, opened from the row's picture.
  video: string;
  text: string;
};

export type ListKind = "list" | "category";

export type ListInput = {
  name: string;
  group: string;
  rows: Row[];
};

export type List = ListInput & {
  // Postgres bigints reach JavaScript as strings.
  id: string;
  kind: ListKind;
};

export type ListSummary = Omit<List, "rows"> & {
  rowCount: number;
};

// Who's signed in.
export type Me = {
  name: string;
  initials: string;
  email: string;
  admin: boolean;
};

// A user as the admin page shows them. paidUntil is a date such as "2027-12-05", or null.
export type UserSummary = {
  id: string;
  name: string;
  email: string;
  admin: boolean;
  paidUntil: string | null;
  // False until they've used their setup link.
  hasPassword: boolean;
  listCount: number;
  createdAt: string;
};

// What the server can find out about a video link. Either may be "" if the site didn't say.
export type VideoInfo = {
  title: string;
  picture: string;
};
