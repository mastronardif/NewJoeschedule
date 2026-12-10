// Reads the old site's shared library (joeschedule.com, the Perl/CGI version) so it can be
// brought into the new one. Only the library comes over, never members' own folders.
import type { Row } from "../shared/types.ts";

export const OLD_SITE = "https://www.joeschedule.com";

// The old site's 45 picture categories, as its Pictures menu listed them, with each one's file.
export const OLD_PICTURE_SETS: Record<string, string> = {
  Accessories: "sch17532564.xml",
  Actions: "sch17497434.xml",
  Animals: "sch69198123.xml",
  Bathroom: "sch90610727.xml",
  Bedroom: "sch90610690.xml",
  "Body Parts": "sch86208568.xml",
  Chores: "sch37456341.xml",
  "Classroom Objects": "sch17531860.xml",
  Clothing: "sch69196891.xml",
  "Color Words": "sch85761918.xml",
  Colors: "sch69195547.xml",
  Commands: "sch17498395.xml",
  "Dining room": "sch90610701.xml",
  Drinks: "sch39398513.xml",
  Emotions: "sch17882238.xml",
  Exercises: "sch97174360.xml",
  Family: "sch17500078.xml",
  Food: "sch85769109.xml",
  "Food (breakfast)": "sch18109096.xml",
  "Food (dessert)": "sch17263444.xml",
  Footwear: "sch17532427.xml",
  Fruit: "sch83899845.xml",
  Furniture: "sch17499717.xml",
  Gender: "sch94839982.xml",
  Holidays: "sch84463344.xml",
  House: "sch17498767.xml",
  "Living Room": "sch90617618.xml",
  "Lowercase Letters": "sch69032883.xml",
  "Musical Instruments": "sch17500439.xml",
  "Number Words": "sch85762082.xml",
  Numbers: "sch86300557.xml",
  Occupations: "sch91487629.xml",
  "Places to go": "sch31766010.xml",
  Pretends: "sch94592822.xml",
  Rooms: "sch90614084.xml",
  Shapes: "sch84028307.xml",
  Sports: "sch17337302.xml",
  Spring: "sch95030586.xml",
  Stationery: "sch17532167.xml",
  Summer: "sch17532755.xml",
  Toys: "sch17347078.xml",
  Transportation: "sch17500475.xml",
  "Uppercase Letters": "sch86294727.xml",
  Vegetables: "sch83899905.xml",
  Yard: "sch91482688.xml",
};

export const oldPictureSetLink = (file: string) => `${OLD_SITE}/cgi/ngfop/pics/${file}`;

// The old site's 35 shared schedules, as its Library menu (schs.pl) listed them. They're ready-made
// step lists, such as Wash your hair, everyone could open: not any member's own lists.
// "sandwhich" is fixed here; the old menu spelled it that way.
export const OLD_SCHEDULES: Record<string, string> = {
  "Letters": "schlettersuc.xml",
  "Class Schedule": "sch102686767.xml",
  "Class Choice Board": "sch102686968.xml",
  "School Communication Forms": "sch15704716.xml",
  "Social questions": "sch97178354.xml",
  "Changing the sheets": "sch12875936.xml",
  "Doing laundry": "sch13217963.xml",
  "Make your bed": "sch12847280.xml",
  "Clearing the table": "sch14650544.xml",
  "Sweeping": "sch12962084.xml",
  "Feed the dog": "sch12849374.xml",
  "Wash your hair": "sch12651741.xml",
  "Washing hands": "sch12692642.xml",
  "Washing hands (boy)": "sch15488083.xml",
  "Go to the bathroom": "sch15429316.xml",
  "Call 9-1-1": "sch12759921.xml",
  "Call Grandma": "sch12760440.xml",
  "Fix breakfast": "sch12960307.xml",
  "Fix lunch": "sch14570579.xml",
  "Get dressed": "sch12759167.xml",
  "Get dressed (winter)": "sch15514559.xml",
  "Trains": "sch13002058.xml",
  "Blocks": "sch13001859.xml",
  "Puzzle": "sch13001792.xml",
  "Play house": "sch13001677.xml",
  "Color": "sch15167474.xml",
  "Make a sundae": "sch13084897.xml",
  "Make Chocolate Chip Cookies": "sch12686642.xml",
  "Make a peanut butter and jelly sandwich": "sch12008232.xml",
  "Make a milkshake": "sch14569362.xml",
  "Morning routine": "sch12960175.xml",
  "Night time routine": "sch12960076.xml",
  "Packing bag for school": "sch12865762.xml",
  "Hang up coat": "sch12921224.xml",
  "Doing homework": "sch12848803.xml",
};

export const oldScheduleLink = (file: string) => `${OLD_SITE}/cgi/ngfop/schs/${file}`;

// Words for pictures that had none on the old site, by the picture's old path. Each was looked at.
export const OLD_PICTURE_WORDS: Record<string, string> = {
  "/cgi/ngfop/members/Sussina/mx020074.jpg": "Bathroom",
  "/cgi/ngfop/members/Sussina/cr15294013.jpg": "Turn on the water",
  "/cgi/ngfop/members/Sussina/pdv264012.jpg": "Take a bath",
  "/cgi/ngfop/members/Sussina/toilet-about.jpg": "Toilet",
  "/cgi/ngfop/members/Sussina/mmp019014.jpg": "Sink",
  "/cgi/ngfop/members/Sussina/clawfoottub.jpg": "Bathtub",
  "/cgi/ngfop/members/Bucci/096C11250002hei=100&wid=100&op_sharpen=1": "Towels",
  "/cgi/ngfop/members/Bucci/ispc045008.jpg": "Shower",
  "/cgi/ngfop/members/Bucci/pdre040901.jpg": "Wash up",
  "/cgi/ngfop/members/Bucci/bld068238.jpg": "Scale",
  "/cgi/ngfop/members/Sussina/abhea0010310.jpg": "Toothbrush",
  "/cgi/ngfop/members/Sussina/pdgr004178.jpg": "Soap",
};

export type OldRow = { picture: string; text: string };
export type OldList = { name: string; rows: OldRow[] };

function decode(text: string) {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? "";

// The old lists are small XML files: a <description> (the name) and <row>s, each with a
// <picture> path and a <name> (the words). Rows that only point at other lists are skipped.
export function parseOldList(xml: string): OldList {
  const rows: OldRow[] = [];
  for (const [, body] of xml.matchAll(/<row>([\s\S]*?)<\/row>/gi)) {
    if (/<MK_LISTBOX>/i.test(body)) continue;
    const picture = decode(tag(body, "picture"));
    const text = decode(tag(body, "name"));
    if (picture || text) rows.push({ picture, text });
  }
  return { name: decode(tag(xml, "description")), rows };
}

// Where an old picture path can be downloaded now. The old site redirects http to https.
export function oldPictureLink(path: string) {
  return /^https?:\/\//i.test(path) ? path.replace(/^http:/i, "https:") : new URL(path, OLD_SITE).href;
}

export type Imported = { rows: Row[]; missing: string[] };

// Turns old rows into new ones, saving each picture with `savePicture`, which returns the new
// pictures/<id> path, or null if the picture couldn't be had. Missing pictures keep their words.
export async function importRows(
  rows: OldRow[],
  savePicture: (link: string) => Promise<string | null>,
): Promise<Imported> {
  const missing: string[] = [];
  const out: Row[] = [];
  for (const row of rows) {
    const picture = row.picture ? await savePicture(oldPictureLink(row.picture)) : "";
    if (row.picture && !picture) missing.push(row.picture);
    const text = row.text || OLD_PICTURE_WORDS[row.picture] || "";
    if (picture || text) out.push({ picture: picture ?? "", video: "", text });
  }
  return { rows: out, missing };
}
