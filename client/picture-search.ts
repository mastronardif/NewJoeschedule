// Where the Pictures search box can look. Each site is one entry, so more can be added later.
//
// "results" sites come back as rows in the Source column, for point and shoot. The server
// does the searching. "tab" sites open in a new tab, and pictures come back with Copy image
// and Ctrl+V.
export type PictureSearch =
  | { name: string; opens: "results" }
  | { name: string; opens: "tab"; address: (words: string) => string };

// Safe search is on for both, since these lists are mostly for kids.
export const PICTURE_SEARCHES: PictureSearch[] = [
  { name: "Bing", opens: "results" },
  {
    name: "Google",
    opens: "tab",
    address: (words) => `https://www.google.com/search?udm=2&safe=active&q=${encodeURIComponent(words)}`,
  },
];
