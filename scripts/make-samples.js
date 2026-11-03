// Writes the sample pictures to public/samples. Real photos stay out of the project.
import { mkdirSync, writeFileSync } from "node:fs";
import { PICTURES } from "../src/sample-data.js";

const outDir = new URL("../public/samples/", import.meta.url);
mkdirSync(outDir, { recursive: true });

for (const { file, emoji, color } of Object.values(PICTURES)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
  <rect width="200" height="200" rx="16" fill="${color}"/>
  <text x="100" y="104" font-size="110" text-anchor="middle" dominant-baseline="central">${emoji}</text>
</svg>
`;
  writeFileSync(new URL(file, outDir), svg);
}

console.log(`Wrote ${Object.keys(PICTURES).length} pictures`);
