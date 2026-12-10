// Brings picture sets and ready-made schedules from the old joeschedule.com library into the
// Library, as read-only categories with their pictures saved in the database. Run it in the app
// container:
//
//   docker compose exec -T app node scripts/import-library.ts Bathroom "Wash your hair"
//   docker compose exec -T app node scripts/import-library.ts --list
//
// Running it again replaces a set rather than adding a second copy.
import { pictureType } from "../src/pictures.ts";
import {
  importRows, OLD_PICTURE_SETS, OLD_SCHEDULES, oldPictureSetLink, oldScheduleLink, parseOldList,
} from "../src/old-library.ts";
import { createPool, createStore } from "../src/store.ts";
import { MAX_PICTURE_BYTES } from "../shared/links.ts";

const LIBRARY_GROUP = "Library";

async function download(link: string) {
  const response = await fetch(link, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${response.status} from ${link}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_PICTURE_BYTES) throw new Error(`${link} is too large`);
  return data;
}

// Where each old name's file is: a picture set or a schedule.
const oldLink = (name: string) =>
  OLD_PICTURE_SETS[name] ? oldPictureSetLink(OLD_PICTURE_SETS[name])
    : OLD_SCHEDULES[name] ? oldScheduleLink(OLD_SCHEDULES[name])
      : null;

const names = process.argv.slice(2);
if (!names.length || names.includes("--list")) {
  console.log(`Picture sets:\n  ${Object.keys(OLD_PICTURE_SETS).join("\n  ")}`);
  console.log(`Schedules:\n  ${Object.keys(OLD_SCHEDULES).join("\n  ")}`);
  process.exit(names.length ? 0 : 1);
}
const unknown = names.filter((name) => !oldLink(name));
if (unknown.length) {
  console.error(`Not an old picture set or schedule: ${unknown.join(", ")}. Use --list to see them.`);
  process.exit(1);
}

const pool = createPool();
const store = createStore(pool);
await store.migrate();
try {
  for (const name of names) {
    const old = parseOldList((await download(oldLink(name)!)).toString("utf8"));
    const { rows, missing } = await importRows(old.rows, async (link) => {
      try {
        const data = await download(link);
        const type = pictureType(data);
        return type ? `pictures/${await store.savePicture(data, type)}` : null;
      } catch (err) {
        console.warn(`  ${(err as Error).message}`);
        return null;
      }
    });
    const id = await store.replaceCategory({ name, group: LIBRARY_GROUP, rows });
    const unnamed = rows.filter((row) => !row.text).length;
    console.log(`${name}: ${rows.length} rows saved as list ${id}`
      + (missing.length ? `, ${missing.length} pictures missing` : "")
      + (unnamed ? `, ${unnamed} without words` : ""));
    for (const path of missing) console.log(`  missing: ${path}`);
  }
} finally {
  await pool.end();
}
