# New JoeSchedule plan

Saved 2026-11-01. A from-scratch rewrite, using the old site at
`C:\FxM\Dev\JoeSchedule\joeschedule` as a guide. The old GitHub repo is read-only for this work,
and everything stays local for now.

## Status

- Done: dev container, using `Dockerfile.dev` and `compose.yaml` (Node 26.13.0, git, curl).
- Done: build step 1 runs on the laptop in `joeschedule-app-1` and `joeschedule-db-1` (2026-11-02).
  Reach it at https://192.168.1.45/joeschedule/ through the OpenHost Nginx, on the home network only.
- Next: the laptop features in build step 3, starting with uploads and web search.
- Done on the laptop (HPEliteBook01), per the OpenHost notes of 2026-11-02: Ubuntu Server, Docker,
  and Nginx, Postgres and sample apps running from `C:\FxM\Dev\OpenHost\OpenHost\server`. It's on
  home Wi-Fi with no router ports forwarded.
- Not done on the laptop, and needed before going public: isolated network, domain and trusted
  certificate, SSH keys only, firewall, Postgres backups.

## What the app does

The app builds lists of pictures with text below them, such as a shower routine, for specific
people. Lists can be sent by link and edited later. Agents will eventually do much of the work a
user did by hand, so they need to save and retrieve lists through the API.

Three columns:

- **Select:** saved lists under group headings, with categories below.
- **Source:** any list or category, shown as rows or as a picture grid.
- **List:** the list being edited.

## Decisions

- **Backend:** Node with Express, in Docker, running on the OpenHost laptop. Python CGI is dropped.
- **Where the work happens:** files stay on this PC and go to git from here. `scripts/sync.sh` copies
  them over SSH to `~/joeschedule` on the laptop, where the containers mount them. This PC runs no
  Docker or Postgres.
- **Databases:** a separate Postgres container for development. The live version uses the existing
  OpenHost Postgres, with its own database and login.
- **Language:** TypeScript throughout, partly for job prospects. Node runs the server's `.ts` files
  directly, `tsc` only checks types, and `shared/types.ts` is used by both the server and the page.
- **Frontend:** a single page in TypeScript with no framework. esbuild bundles `client/` into
  `public/build/`, and SortableJS handles dragging.
- **Storage:** lists in Postgres, with their own database and login, and pictures as files in a
  Docker volume, all behind one small module.
- **Rows:** a picture or video link, text, and an optional short label like "7:00pm" or "Reward".
- **Reordering:** keep point-and-shoot, and add drag-to-reorder.
- **Picking:** click a picture to fill the selected row, or tick several and use the arrow.
- **Pictures:** save a copy on the server when one is added. Videos stay as links.
- **Sending:** read-only short links with a random code, and a Copy link button first.
- **Web search:** an official image search API behind one module. Try Pixabay first, then Brave if
  the results are too thin. Don't go back to parsing search pages.
- **Agents:** a revocable key per agent, drafts for review, and version history.
- **Login:** none while it's local and single-user, but a real login before it goes public.
- **Old data:** pictures and lists stay on the Pair web server. No import in the first version.
- **Privacy:** real photos of children and real lists stay out of git, and links stay out of search
  engines.

## Dropped

`w:m` boxes, Cards, Reward, Left2rt, Story, Matching, Form, Embed, the different save types,
printing, paid subscriptions, email, Golf and Minds.

## Later

Saving to iPhone, sending texts from the app, and a Claude connector for agents.

## Build order

1. Node, Postgres and frontend in Docker on the laptop: three-column screen, rows and grid views,
   point-and-shoot and drag, save and reopen, sample pictures and tests.
2. Optional Pair demo: the same frontend saving to browser storage, uploaded as plain files. The
   owner hasn't confirmed this yet.
3. Laptop features: web search, uploads, short links, agent keys, drafts and history.

## Open items

- Laptop: the app has no login, and anyone on the home Wi-Fi can reach Nginx. Use sample data only
  there until login is built.
- Laptop: Nginx needs a larger `client_max_body_size` for uploads, and the frontend must keep using
  relative URLs because Nginx strips the path prefix.
- Old site: security notes are in `PRIVATE-NOTES.md`, which stays out of git.
- Add a password in Nginx before the first real list or photo goes on the laptop.
- GitHub: `mastronardif/NewJoeschedule` stays private. To go public for recruiters, publish a fresh
  repo with a single starting commit.
