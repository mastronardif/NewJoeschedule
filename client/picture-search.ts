// Where the search box can look. Each site is one entry, so more can be added later.
//
// "results" sites come back as rows in the Source column, for point and shoot. The server
// does the searching: "pictures" rows have only a picture, and "videos" rows have a video
// with its picture and title. "tab" sites open in a new tab, and pictures come back with
// Copy image and Ctrl+V.
export type PictureSearch =
  | { name: string; opens: "results"; finds: "pictures" | "videos" }
  | { name: string; opens: "tab"; address: (words: string) => string };
export type ResultsSearch = Extract<PictureSearch, { opens: "results" }>;

// Safe search is on for all of them, since these lists are mostly for kids.
export const PICTURE_SEARCHES: PictureSearch[] = [
  { name: "Bing", opens: "results", finds: "pictures" },
  {
    name: "Google",
    opens: "tab",
    address: (words) => `https://www.google.com/search?udm=2&safe=active&q=${encodeURIComponent(words)}`,
  },
  { name: "YouTube", opens: "results", finds: "videos" },
];
