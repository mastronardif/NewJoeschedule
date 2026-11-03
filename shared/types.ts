// The shape of a list, shared by the server and the page.
export type Row = {
  media: string;
  text: string;
  label: string;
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
