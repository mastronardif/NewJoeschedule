# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

JoeSchedule makes picture schedules for autistic people: each row is a picture or a video link,
with text underneath. This is a from-scratch rewrite of the old Perl/CGI site on Pair, which it
will replace. `PLAN.md` is the source of truth for decisions, status, and what's next. Read it
before proposing work.

## Commands

Files stay on this PC. `scripts/sync.sh`, run from Git Bash, copies them over SSH to `~/joeschedule`
on the HP laptop (`frank@192.168.1.45`), where Docker runs the app and its Postgres.

```bash
scripts/sync.sh          # copy and rebuild the page; the server restarts by itself
scripts/sync.sh up       # copy, then rebuild and restart the containers (after package changes)
scripts/sync.sh test     # copy, then type check, build, and run all tests in the container
```

The app is at https://192.168.1.45/joeschedule/, on the home network only, behind OpenHost's Nginx.

## Layout

- `src/`: Express 5 server in TypeScript. Node runs the `.ts` files directly, and `tsc` only checks types.
- `client/`: the page, bundled by esbuild into `public/build/`. There's no framework.
- `shared/`: types and link rules used by both the server and the page.
- `prompts/`: prompt files for the AI button.
- `test/`: `node --test`, run against a throwaway Postgres database.

The front end must use relative URLs, because Nginx serves the app under `/joeschedule/`.

## Related projects

These are one system in the owner's mind, and they move between them in one conversation.

- **OpenHost:** `C:\FxM\Dev\OpenHost` (the project is in its nested `OpenHost/` folder). It runs
  the HP laptop's Nginx, Postgres, and apps. JoeSchedule joins its `joeschedule-web` network.
- **Case Management:** `C:\Users\mastronardif\source\repos\CaseMangement` (the folder name really
  is spelled that way). It's a .NET 9 and React app. Its `WebAppMulti\Database\Scripts\ask_claude.py`
  wraps `claude -p` on the owner's Claude subscription.
- **AI gateway:** planned, not built. It's a REST wrapper around Case Management's `ask_claude.py`
  that JoeSchedule's AI button will call (`POST http://ask-ai:8000/ask`). Until then, the button
  uses `mockAskAi` in `src/ask-ai.ts`. The design is in `PLAN.md`, under "AI button".
- **Next, as of 2026-11-05:** run Case Management in OpenHost with a mock database, then build
  the AI gateway.
