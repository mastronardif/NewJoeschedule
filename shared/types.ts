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

// What the server can find out about a video link. Either may be "" if the site didn't say.
export type VideoInfo = {
  title: string;
  picture: string;
};
