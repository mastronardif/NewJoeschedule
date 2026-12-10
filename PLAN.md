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
- **Rows:** a picture, an optional video link, and text, shown picture on top with the text
  underneath everywhere. The old label, such as a time, was dropped as unused. The app is for
  picture schedules for autistic people, so missing pictures matter.
- **Column widths (2026-12-01):** drag bars between the columns, like the old site's frames
  (`client/columns.ts`). Arrow keys work on a focused bar, double-click resets, and « tucks the
  Select column away. Remembered in the browser only.
- **Reordering:** keep point-and-shoot, and add drag-to-reorder.
- **Picking:** a row is one record, as on the old site. Point at a row, then click a Source row to
  copy all of it there, and the selection stays put. Or tick several and use the arrow.
- **Videos:** clicking a video, in Source or the List, plays it over the page. YouTube uses its
  privacy-enhanced player.
- **Pictures:** a row's picture is a link, a sample, or a saved picture at `pictures/<id>`. Saved
  pictures come from Ctrl+V (such as a Snipping Tool snip), Upload picture, or a file dropped on a
  row. They're stored in Postgres in the `pictures` table, so one backup covers lists and pictures.
  PNG, JPEG, WebP and GIF only, up to 5 MB, checked by their first bytes. Only https links work, and
  a picture that won't load shows "Picture missing". Videos stay as links.
- **Later for pictures:** a "keep a copy" button that saves a linked picture, and cleaning up saved
  pictures no list uses.
- **View page:** `view.html?list=<id>` opens from View in the Select column, in a new tab. It shows
  the saved list as a List or as Cards, 3.5 × 2 in business cards like the old site, with Print.
  Open on phone shows a QR code of the page's address for an iPhone camera to scan.
- **Save as picture (2026-11-28):** on the View page. `client/list-picture.ts` draws the list on a
  canvas as JPEGs, 1080 wide, each row's picture with its text under it, at most 8 rows per
  picture so texts don't blur. Phones get Share (to Messages, Mail or Photos); the PC downloads
  them. This is for texting a schedule while the site is home-only. Pictures from sites that don't
  allow reading them (CORS) show "Picture missing"; Bing, YouTube and saved pictures all work.
- **Sending:** read-only short links with a random code, and a Copy link button first. Email opens
  the user's own mail app with the link.
- **Shared views (built 2026-11-25):** a shared view is (a list) × (a view definition), like the old
  site's many forms of one list. `https://…/joeschedule/s/<code>` opens it with no login.
  - **Definitions:** in `shared/views.ts`. Each is a template plus settings:
    - `def.list`: rows, read-only.
    - `def.np`: steps, one row at a time with Back/Next, swipe and arrow keys.
    - `def.chores`: rows with tick boxes, for chores or shopping.
  - **Adding a view:** a new way to show a list is usually a new definition. Games and the like
    would be a new template.
  - **Page:** built on the server (`src/share-page.ts`), with all saved text escaped and a strict
    Content-Security-Policy. `client/share.ts` only runs Back/Next and the ticks. Ticks and the
    current step stay in that phone's browser, so the list never changes.
  - **Links:**
    - A link always shows the list as it is now.
    - A code is 8 characters and stops working when turned off (`DELETE /api/shares/<code>`) or
      when the list is deleted. Anyone with a link can see the list, by the owner's choice.
    - On the home Wi-Fi only for now (192.168.1.45).
  - **API:** `GET /api/views`; `POST /api/lists/<id>/shares {view}` returns `{code, link}`.
  - **Making one:** Share link… on the view page picks a definition, makes the link, shows a QR
    code and copies it. `/v/<id>/<def>` previews without making a link.
  - **Send to (built 2026-11-26):** in the same box, Send to [contact] makes a new link and sends
    it through MailGateway (`src/mail-gateway.ts`). For now it arrives as an email, since the
    carriers closed email-to-text.
    - **Routes:** `GET /api/contacts` gives names only; `POST /api/lists/<id>/send {view, to}`.
    - **Contacts:** MailGateway holds the list and the addresses (`MG_SMS_<NAME>` in its `.env`).
      JoeSchedule and the page only see names.
    - **Settings:** `MAILGATEWAY_URL` and `MAILGATEWAY_TOKEN` in the HP's `.env`. The token is a copy
      of MailGateway's `MG_API_TOKEN_JOESCHEDULE`. The app joins the internal `mailgateway-api`
      network, so start MailGateway first.
    - **Without those settings:** the box offers Copy link only.
    - **Failures:** a send that fails turns its link off again.
  - **On the phone's home screen (built 2026-12-07):** a shared link is a small PWA.
    - **Manifest:** each link has its own at `s/<code>/manifest.webmanifest`, so Add to Home Screen
      opens that one schedule, under the list's name with the star icon (`public/icons/`).
      Previews (`/v/`) have none.
    - **Offline:** `public/sw.js` (scope `s/` only, never the API or `/v/`) saves the page, its
      styles and its pictures. It goes to the network first, so a phone with a connection always
      gets the newest list; a turned-off link (404) is removed from the phone when next opened.
    - **Tip:** iPhones get a quiet "Share, then Add to Home Screen" line; Android gets an
      Add to home screen button.
    - **Needs a real certificate:** browsers refuse service workers and installs over the HP's
      self-signed https, so today the pages just work online. Tested through an SSH tunnel on
      localhost: installable with no errors, and the list and pictures showed with the network off.
- **Web search (done):** a Pictures search box in the Select column. The server reads Bing's
  results page (`src/picture-search.ts`) and the results show as Source rows, 30 per page, for
  point and shoot. Shooting a result saves a copy of Bing's thumbnail as a saved picture, fetched
  only from Bing's picture servers. Google refuses framing and reading, so it opens in a new tab
  for Copy image and Ctrl+V. The owner chose this knowing it breaks Bing's terms and can stop
  working when Bing changes its page; a Bing frame was tried first and dragging from it failed.
- **YouTube search (done 2026-11-07):** a YouTube button in the same search box. The server reads
  YouTube's results page (`src/video-search.ts`) with Restricted Mode on, and each result is a
  Source row with the video, its picture and its title as the text, so it plays like any video
  row. One page of about 20; more would need YouTube's fragile scrolling address. Like Bing, this
  breaks YouTube's terms and can stop working. Its pictures stay links, like a pasted YouTube
  link's. An AI for videos comes later.
- **Video search, later, only if reading the page breaks or gets blocked:** switch to the YouTube
  Data API. It's free with a Google Cloud key (no card needed for the free quota): 10,000 units a
  day, and a search costs 100, so about 100 searches a day. The key goes in the HP's `.env`. Keep
  the page reading until then, since this is a low-cost site.
- **Web search, later:** add Brave or Pixabay through their official APIs as other choices in
  `client/picture-search.ts`. Their keys go in the laptop's `.env`.
- **Agents:** a revocable key per agent, drafts for review, and version history.
- **Login and users (built 2026-12-05):** email and password, with each user seeing only their own
  lists plus the shared categories and Library. It's the old site's flow made safer: the old site
  emailed a registration key and later the password itself.
  - **Adding a user (semi-automatic):** after someone pays, the owner adds them on `admin.html`
    (Users, in the profile card) with name, email and "paid until", a year on by default. The page
    writes the email to send, with a one-time setup link good for 7 days; "Open in my email" fills
    it in. The user picks their own password there. "New setup link" covers lost links and
    forgotten passwords. "+1 year" records a renewal.
  - **Command line:** `scripts/add-user.ts`, run in the container, does the same. That's how the
    owner's admin account was made. The first admin gets the lists made before login.
  - **New users** start with copies of the sample lists.
  - **Safety:** scrypt password hashes. Sessions last 30 days in an HttpOnly, Secure, SameSite=Lax
    cookie on `/joeschedule/` only. Tokens are stored only as hashes. 5 wrong passwords lock an
    email for 15 minutes.
  - **Still public:** `/s/<code>` share links and `/pictures/<id>`.
  - **Later:**
    - Enforce "paid until" (the free plan's limits).
    - Email setup links automatically, once MailGateway can send to a new address.
    - Let users change their own password while signed in.
    - Make picture ids hard to guess, since pictures are public by id.
- **Old data:** members' pictures and lists stay on the Pair web server and are never imported,
  including Bucci's, which is treated as a member.
- **Old library (started 2026-12-03):** the old site's shared library comes over, one set at a
  time, as read-only categories in the group `Library`, shown as "Library ★" in Select. Clicking one
  opens it in Source, where rows are ticked into a list.
  - **How:** `scripts/import-library.ts <set>…`, run in the app container. It reads the old XML
    (`src/old-library.ts`) and saves each picture into the `pictures` table. Running it again
    replaces the set. Old pictures without words get words from `OLD_PICTURE_WORDS`, each one
    looked at first.
  - **What's there:** 45 picture sets (the old Pictures menu, in `OLD_PICTURE_SETS`, files in
    `/cgi/ngfop/pics/`) and 35 shared schedules (the old Library menu `schs.pl`, in
    `OLD_SCHEDULES`, files in `/cgi/ngfop/schs/`). Both use the same XML, and the script takes
    either name; `--list` shows them all.
  - **Done:** Bathroom (12 pictures); Wash your hair (8 rows, 2026-12-10).
  - **Pictures' rights:** many look like 2000s stock clip art (names like `pd…`, `cr…`, `mx…`).
    Check where they came from before charging for the library.
  - **Later:** the other 34 schedules and 44 picture sets, then list kinds (choice board,
    first/then, token board), games and RDI-inspired cards.
- **Privacy:** real photos of children and real lists stay out of git, and links stay out of search
  engines.

## Dropped

`w:m` boxes, Cards, Reward, Left2rt, Story, Matching, Form, Embed, the different save types,
printing, paid subscriptions, email, Golf and Minds.

## Later

Saving to iPhone, sending texts from the app, and a Claude connector for agents.

**AI button (page done 2026-11-04; real AI wired 2026-11-06).** An [AI] button next to the Source
heading opens a form for an ask such as "a 3 row list of a boy planting a flower". The answer shows
as Source rows for point and shoot, like picture search. Pick picture… on each row opens a grid
of Bing's other pictures for its words.

- **Built:** the button, the form and `POST /api/ask-ai`, using `prompts/make-list.txt` and
  `src/ask-ai.ts`.
  - **Real answers:** with `AI_GATEWAY_URL` and `AI_GATEWAY_KEY` in the HP's `.env`,
    `gatewayAskAi` calls the AI gateway (`C:\FxM\Dev\AiGateway`, in `~/aigateway` on the HP).
    The two share the private `ai-gateway` Docker network.
  - **Practice answers:** without those settings, `mockAskAi` makes up the answer for a few
    routines.
  - **Showing which:** `GET /api/ask-ai` says which one is in use, so the form can say so.
  - **Tried for real on 2026-11-06:** one ask through the gateway on the PC took 8.8 s and cost
    $0.04. Claude's JSON was read on the first try.
- **Nginx:** `/joeschedule/` waits up to 300 s for an answer (`proxy_read_timeout`), because a
  real ask and its one retry can pass Nginx's default 60 s.
- **Bing problem (2026-11-04):** with safe search (`adlt=strict`, or its cookie), Bing uses only
  the first word of a search, so "red bus" finds red things. This also affects the Pictures search.
  For now the search words put the most important word first. The real fix is a picture search
  with an official API, such as Pixabay or Brave, as already planned.

Still to do:

- The server fills `{task}` in JoeSchedule's own prompt file, kept in this repo, and gets back JSON
  with a list name and, for each row, its text and picture search words. It checks the answer
  against `shared/types.ts`, asks once more if it doesn't match, then fills each picture from the
  first Bing result.
- JoeSchedule doesn't call Claude itself. It calls an AI gateway with
  `POST http://ask-ai:8000/ask {prompt, caller: "joeschedule", mode}` over a private Docker network.
  Nginx doesn't route to the gateway, and a shared key in both `.env` files goes in a header.
- The gateway is built around the owner's `ask_claude.py` from Case Management
  (`CaseMangement\WebAppMulti\Database\Scripts`), which stays the one copy and will grow.
  - **`agent` mode, first:** runs `claude -p` on the subscription, with the login token
    `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`.
  - **`quick` mode, later:** calls the Anthropic API with a key. It's for a faster button and is
    required before paying users, because the subscription is for the owner's own use.
  - **Kept in the gateway:** the usage log (with `caller`), a queue of one or two asks at a time,
    cost caps per caller, model choice and a 2-minute timeout.
  - **No tools:** the gateway forces no tools on web asks. `ask_claude.py` needs a real tools-off
    option for this, because `--allowed-tools ""` still leaves the read-only tools on.
- Where the gateway lives isn't decided. It could be a container in Case Management's compose file
  once that's deployed to the HP, or later its own AI gateway container in OpenHost for every app.
- If the gateway is down, JoeSchedule shows "AI isn't available right now" and everything else
  still works.

The owner plans to replace the paid Pair CGI site with this app; it once had paying users at
$20 a year. Printers are still unreliable and iPhones are everywhere, so sending a list to a phone
matters most, possibly with a companion iPhone app that uses this app's API.

## Build order

1. Node, Postgres and frontend in Docker on the laptop: three-column screen, rows and grid views,
   point-and-shoot and drag, save and reopen, sample pictures and tests.
2. Optional Pair demo: the same frontend saving to browser storage, uploaded as plain files. The
   owner hasn't confirmed this yet.
3. Laptop features: web search, uploads, short links, agent keys, drafts and history.

## Open items

- Tidy-up, later: `src/app.ts` holds every route. Split it into Express routers by area
  (`src/routes/lists.ts`, `pictures.ts`, `ai.ts`), with `store.ts` as the data layer, a light MVC.
  Also move the AI popup and picture picker out of `client/app.ts` into `client/ai.ts`. These are
  straight moves with no change in behavior.

- Laptop: the frontend must keep using relative URLs because Nginx strips the path prefix. Nginx
  allows 6 MB bodies on `/joeschedule/`, set in OpenHost's `default.conf`.
- Backups: lists and saved pictures are only on the laptop. Back up its JoeSchedule Postgres.
- Old site: security notes are in `PRIVATE-NOTES.md`, which stays out of git.
- Add a password in Nginx before the first real list or photo goes on the laptop.
- GitHub: `mastronardif/NewJoeschedule` stays private. To go public for recruiters, publish a fresh
  repo with a single starting commit.
