import express from "express";
import type { ErrorRequestHandler, Response } from "express";
import { isPictureLink, MAX_PICTURE_BYTES, WEB_LINK } from "../shared/links.ts";
import type { ListInput, Row } from "../shared/types.ts";
import { DEFAULT_VIEW, SHARE_CODE, VIEW_DEFS, viewDef } from "../shared/views.ts";
import { defaultMailGateway, PUBLIC_URL } from "./mail-gateway.ts";
import { notFoundPage, sharePage } from "./share-page.ts";
import { AiAnswerError, AiUnavailableError, askAi, buildPrompt, MAX_ASK, parseAiList, usingRealAi } from "./ask-ai.ts";
import type { AiList } from "./ask-ai.ts";
import { pictureType } from "./pictures.ts";
import { CategoryReadOnlyError } from "./store.ts";
import type { Store } from "./store.ts";
import { fetchThumbnail, isBingThumbnail, searchPictures } from "./picture-search.ts";
import { videoInfo } from "./video-info.ts";
import { searchVideos } from "./video-search.ts";

const MAX_ROWS = 500;
const MAX_NAME = 200;
const MAX_TEXT = 2000;

class BadRequest extends Error {}

function cleanString(value: unknown, field: string, max: number) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new BadRequest(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequest(`${field} is longer than ${max} characters`);
  return trimmed;
}

function parseRow(raw: unknown): Row {
  const row = (raw ?? {}) as Partial<Record<keyof Row, unknown>>;
  const picture = cleanString(row.picture, "picture", MAX_TEXT);
  if (picture && !isPictureLink(picture)) {
    throw new BadRequest("picture must be a sample, a saved picture or an https:// link");
  }
  const video = cleanString(row.video, "video", MAX_TEXT);
  if (video && !WEB_LINK.test(video)) throw new BadRequest("video must be an https:// link");
  return {
    picture,
    video,
    text: cleanString(row.text, "text", MAX_TEXT),
  };
}

function parseList(raw: unknown): ListInput {
  const body = (raw ?? {}) as Partial<Record<keyof ListInput, unknown>>;
  const name = cleanString(body.name, "name", MAX_NAME);
  if (!name) throw new BadRequest("name is required");
  const group = cleanString(body.group, "group", MAX_NAME);

  const rows = body.rows ?? [];
  if (!Array.isArray(rows)) throw new BadRequest("rows must be a list");
  if (rows.length > MAX_ROWS) throw new BadRequest(`a list can have at most ${MAX_ROWS} rows`);

  return { name, group, rows: rows.map(parseRow) };
}

const handleErrors: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof BadRequest) {
    res.status(400).json({ error: err.message });
  } else if (err instanceof CategoryReadOnlyError) {
    res.status(409).json({ error: "Categories can't be changed" });
  } else if (err.type === "entity.too.large") {
    res.status(413).json({ error: "That's too large to save. Pictures can be up to 5 MB." });
  } else if (err.status >= 400 && err.status < 500) {
    // Errors from express.json, such as bad JSON or a body that's too large.
    res.status(err.status).json({ error: "Bad request" });
  } else {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
};

// The parts that reach other sites, swappable so the tests don't depend on YouTube, Bing or the AI.
const SERVICES = {
  videoInfo, searchPictures, searchVideos, fetchThumbnail, askAi, realAi: usingRealAi,
  mail: defaultMailGateway, publicUrl: PUBLIC_URL,
};

// MailGateway's contact names.
const CONTACT = /^[a-z0-9][a-z0-9-]{0,30}$/;

export function createApp(store: Store, services: Partial<typeof SERVICES> = {}) {
  const {
    videoInfo: getVideoInfo, searchPictures: search, searchVideos: findVideos, fetchThumbnail: download, askAi: ask, realAi,
    mail, publicUrl,
  } = { ...SERVICES, ...services };
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Ids are bigints, so anything else simply isn't found instead of being a database error.
  app.param("id", (req, res, next, id) => {
    if (/^[1-9]\d{0,17}$/.test(id)) next();
    else res.status(404).json({ error: "List not found" });
  });

  app.get("/api/lists", async (req, res) => {
    res.json(await store.allLists());
  });

  app.get("/api/lists/:id", async (req, res) => {
    const list = await store.getList(req.params.id);
    if (list) res.json(list);
    else res.status(404).json({ error: "List not found" });
  });

  app.post("/api/lists", async (req, res) => {
    res.status(201).json(await store.createList(parseList(req.body)));
  });

  app.put("/api/lists/:id", async (req, res) => {
    const list = await store.updateList(req.params.id, parseList(req.body));
    if (list) res.json(list);
    else res.status(404).json({ error: "List not found" });
  });

  app.delete("/api/lists/:id", async (req, res) => {
    if (await store.deleteList(req.params.id)) res.status(204).end();
    else res.status(404).json({ error: "List not found" });
  });

  // Shared links. Anyone with the link can see the list, read-only.
  app.get("/api/views", (req, res) => {
    res.json(VIEW_DEFS);
  });

  app.post("/api/lists/:id/shares", async (req, res) => {
    const view = req.body?.view ?? DEFAULT_VIEW;
    if (typeof view !== "string" || !viewDef(view)) {
      throw new BadRequest(`view must be one of ${VIEW_DEFS.map((def) => def.name).join(", ")}`);
    }
    const code = await store.createShare(req.params.id, view);
    if (code) res.status(201).json({ code, view, link: `s/${code}` });
    else res.status(404).json({ error: "List not found" });
  });

  // Who a link can be sent to, by name. Empty when MailGateway isn't set up or isn't answering.
  app.get("/api/contacts", async (req, res) => {
    if (!mail.available) {
      res.json({ available: false, contacts: [] });
      return;
    }
    try {
      res.json({ available: true, contacts: await mail.contacts() });
    } catch (err) {
      console.error("Getting contacts failed:", err);
      res.json({ available: false, contacts: [], error: "Sending isn't available right now." });
    }
  });

  // Makes a read-only link and sends it to a contact through MailGateway.
  app.post("/api/lists/:id/send", async (req, res) => {
    const view = req.body?.view ?? DEFAULT_VIEW;
    const to = req.body?.to;
    if (typeof view !== "string" || !viewDef(view)) throw new BadRequest("view isn't a view definition");
    if (typeof to !== "string" || !CONTACT.test(to)) throw new BadRequest("to must be a contact's name");
    const list = await store.getList(req.params.id);
    if (!list) {
      res.status(404).json({ error: "List not found" });
      return;
    }
    const code = await store.createShare(list.id, view);
    if (!code) {
      res.status(404).json({ error: "List not found" });
      return;
    }
    const link = new URL(`s/${code}`, publicUrl).href;
    try {
      await mail.send({ id: `joeschedule-${code}-${to}`, to, subject: list.name.slice(0, 40), text: list.name, link });
    } catch (err) {
      console.error("Sending a list failed:", err);
      await store.turnOffShare(code);
      res.status(502).json({ error: "Couldn't send it right now. Try again later, or copy the link instead." });
      return;
    }
    res.status(202).json({ code, link, to });
  });

  app.delete("/api/shares/:code", async (req, res) => {
    if (SHARE_CODE.test(req.params.code) && await store.turnOffShare(req.params.code)) res.status(204).end();
    else res.status(404).json({ error: "Share not found" });
  });

  async function sendShare(res: Response, listId: string | null, view: string, base: string, key: string) {
    const def = viewDef(view);
    const list = def && listId && /^[1-9]\d{0,17}$/.test(listId) ? await store.getList(listId) : null;
    res.set({
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
      // The page's own files only, and pictures from https sites, since rows can link to them.
      "Content-Security-Policy": "default-src 'self'; img-src 'self' https:; base-uri 'self'; frame-ancestors 'none'; form-action 'none'",
    });
    if (list && def) res.send(sharePage(list, def, { base, key }));
    else res.status(404).send(notFoundPage(base));
  }

  app.get("/s/:code", async (req, res) => {
    const share = SHARE_CODE.test(req.params.code) ? await store.getShare(req.params.code) : null;
    await sendShare(res, share?.listId ?? null, share?.view ?? "", "../", `share:${req.params.code}`);
  });

  // The owner's preview of a list with any definition, before making a link.
  app.get("/v/:list", async (req, res) => {
    await sendShare(res, req.params.list, DEFAULT_VIEW, "../", `preview:${req.params.list}:${DEFAULT_VIEW}`);
  });
  app.get("/v/:list/:view", async (req, res) => {
    const { list, view } = req.params;
    await sendShare(res, list, view, "../../", `preview:${list}:${view}`);
  });

  app.get("/api/video-info", async (req, res) => {
    const link = typeof req.query.link === "string" ? req.query.link.trim() : "";
    const info = await getVideoInfo(link);
    if (info) res.json(info);
    else res.status(400).json({ error: "Only YouTube and Vimeo links have a picture and title" });
  });

  // The picture's bytes are the whole request body, whatever type the browser says it is.
  app.post("/api/pictures", express.raw({ type: () => true, limit: MAX_PICTURE_BYTES }), async (req, res) => {
    const data: unknown = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) throw new BadRequest("No picture was sent");
    const type = pictureType(data);
    if (!type) throw new BadRequest("Only PNG, JPEG, WebP and GIF pictures can be saved");
    res.status(201).json({ picture: `pictures/${await store.savePicture(data, type)}` });
  });

  // Bing picture search, shown as rows in the Source column.
  app.get("/api/picture-search", async (req, res) => {
    const words = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const page = Number(req.query.page ?? 1);
    if (!words || words.length > 100) throw new BadRequest("Type what you're looking for, up to 100 characters");
    if (!Number.isInteger(page) || page < 1 || page > 20) throw new BadRequest("page must be from 1 to 20");
    try {
      res.json({ page, ...(await search(words, page)) });
    } catch (err) {
      console.error("Picture search failed:", err);
      res.status(502).json({ error: "Bing's picture search isn't answering right now. Try again, or use Google ↗." });
    }
  });

  // YouTube video search, shown as rows in the Source column with each video's picture and title.
  app.get("/api/video-search", async (req, res) => {
    const words = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!words || words.length > 100) throw new BadRequest("Type what you're looking for, up to 100 characters");
    try {
      res.json({ page: 1, ...(await findVideos(words)) });
    } catch (err) {
      console.error("Video search failed:", err);
      res.status(502).json({ error: "YouTube's search isn't answering right now. Try again later." });
    }
  });

  // Saves a copy of a search result's picture, so a list doesn't depend on Bing keeping it.
  app.post("/api/pictures/from-search", async (req, res) => {
    const link = typeof req.body?.link === "string" ? req.body.link : "";
    if (!isBingThumbnail(link)) throw new BadRequest("Only Bing search pictures can be copied this way");
    let data: Buffer;
    try {
      data = await download(link);
    } catch (err) {
      console.error("Saving a search picture failed:", err);
      res.status(502).json({ error: "Couldn't get that picture from Bing. Try again." });
      return;
    }
    const type = pictureType(data);
    if (!type) throw new BadRequest("That search result isn't a picture");
    res.status(201).json({ picture: `pictures/${await store.savePicture(data, type)}` });
  });

  // Who's logged in. There's no login yet, so it's always the owner, marked as a stand-in.
  // When login is built, only this changes; the page's profile button already uses it.
  app.get("/api/me", (req, res) => {
    res.json({ name: "Frank M", initials: "FM", real: false });
  });

  // Whether the AI button gets real answers, so its form can say so.
  app.get("/api/ask-ai", (req, res) => {
    res.json({ real: realAi });
  });

  // The AI button. The AI writes each row's text and picture search words, and each row gets
  // the first Bing picture for its words. The rows go in the Source column, like a search.
  app.post("/api/ask-ai", async (req, res) => {
    const task = cleanString(req.body?.ask, "ask", MAX_ASK);
    if (!task) throw new BadRequest("Type the list you'd like first");
    let list: AiList | null = null;
    // An answer that isn't a usable list is asked for once more.
    for (let tries = 0; tries < 2 && !list; tries++) {
      try {
        list = parseAiList(await ask(buildPrompt(task), task));
      } catch (err) {
        if (!(err instanceof AiAnswerError)) {
          console.error("Asking the AI failed:", err);
          const error = err instanceof AiUnavailableError ? err.message : "AI isn't available right now. Try again later.";
          res.status(502).json({ error });
          return;
        }
        console.warn("The AI's answer couldn't be used:", err.message);
      }
    }
    if (!list) {
      res.status(502).json({ error: "Couldn't make a list from that. Try saying it another way." });
      return;
    }
    // A row whose picture search fails keeps its text, and the user can find a picture by hand.
    // Each row's search words come back too, so the page can offer other pictures for them.
    const found = await Promise.all(list.rows.map(({ search: words }) => search(words, 1).catch(() => null)));
    // Each row takes the first picture an earlier row hasn't, since steps often search alike
    // words and Bing's safe search only uses the first word.
    const used = new Set<string>();
    const rows: (Row & { search: string })[] = list.rows.map(({ text, search: words }, index) => {
      const pictures = found[index]?.results.map((result) => result.picture) ?? [];
      const picture = pictures.find((link) => !used.has(link)) ?? pictures[0] ?? "";
      used.add(picture);
      return { picture, video: "", text, search: words };
    });
    res.json({ name: list.name, rows });
  });

  // A saved picture never changes, so browsers can keep it for good.
  app.get("/pictures/:id", async (req, res) => {
    const picture = await store.getPicture(req.params.id);
    if (!picture) {
      res.status(404).end();
      return;
    }
    res.set({
      "Content-Type": picture.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    res.send(picture.data);
  });

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(express.static(new URL("../public/", import.meta.url).pathname));

  app.use(handleErrors);

  return app;
}
