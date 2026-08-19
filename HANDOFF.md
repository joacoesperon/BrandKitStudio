# Handoff notes — read this first

This file exists so an agent picking up this repo cold (no prior conversation) understands what it is, why it looks the way it does, and what's actually left to do. It's not user-facing — delete or fold into README once the project stabilizes if it stops being useful.

## What this repo is

**Brandkit Studio** is a generic AI content-generation studio: point it at a brand (identity, products, mascot, audience), and it generates static ads, carousels, video reels, and organic content plans for that brand. It started as a real internal tool built for one specific business (a trading-bot company), and was deliberately extracted and genericized to be a public GitHub portfolio piece — a live demo anyone can visit and poke at, plus a repo other people can clone and point at their own brand.

**The core idea driving every decision below:** nothing in the code should assume a specific brand. Brand identity lives entirely in the `brand/` folder as plain files (`brand-dna.json`, `mascot.json`, `avatars.json`, prompt libraries, agent system prompts). Swap that folder's contents and the whole app — every tool — generates content for a different brand with zero code changes. That property already held in the original codebase (it was well-architected that way); the work here was removing the places where a specific brand had leaked into code, copy, or example data anyway.

## Why it's a fresh repo with no history

The original repo (still exists elsewhere, not related to this one) had a live Meta API access token committed to git history, plus the actual trading-bot source code — both already pushed to a public GitHub repo before anyone noticed. This repo was built from scratch (`git init`, no shared history) containing only `backend/` and `frontend/` from that original project, so none of that ever entered this repo's history. Don't go looking for "the old commits" — there aren't any, on purpose.

## What actually changed from the original

1. **Scope cut down to the app itself.** Left out: the trading bot's marketing site, its legal docs, the bot's actual source code, and internal business-strategy notes (revenue targets, ad account IDs, etc.). Kept: `backend/` (FastAPI) + `frontend/` (React/Vite dashboard) — the actual software.

2. **Brand data replaced with a fictional example.** Everything under `brand/` now describes "Aurora Coffee Co." — a made-up specialty-coffee subscription, invented purely to give the app something coherent to run against out of the box. It's not a real brand and isn't meant to be treated as one; it's a placeholder for whoever clones this to replace with their own.

3. **All brand-specific strings removed from code.** Things like the FastAPI app title, User-Agent headers, a hardcoded Instagram account ID, an image-gallery page title, health-check messages — anywhere the original business's name or specifics were hardcoded instead of read from `brand/`. Also deleted one genuinely dead file (`backend/tools/static_ads/templates.md`, ~370 lines of hardcoded ad copy that nothing in the code actually read anymore — the real template source is `brand/data/static-ads-prompts.json`).

4. **UI translated to English throughout.** The original mixed Spanish and English across pages. Went through every page, component, and API error message; should be fully English now (verified with repeated greps for accented characters and common Spanish words/verb forms — if you find leftover Spanish, it slipped through, not intentional).

5. **`director-prompt.md` and `scout-prompt.md` rewritten generic, and shortened.** These are the system prompts for the two AI agents (Director writes reel scripts, Scout plans a week of organic posts). The originals were long, deeply crafted, and tightly written around one specific mascot character and business rules — `director-prompt.md` in particular had a ~300-line "candle physics" writing guide (how a literal candle's wick/wax/flame should move to convey emotion) that only makes sense for that one character. Rather than mechanically search-replacing candle terminology into something nonsensical, both prompts were **condensed** into shorter generic versions (director: 599→89 lines, scout: 134→78 lines) that keep the mechanics (reel types, PLAN step, hard rules, mascot-driven physics as a concept) but lost the deep craft-writing depth of the original. This was a deliberate scope/time tradeoff, discussed and accepted — **if the goal shifts toward showcasing prompt-engineering depth rather than just app architecture, this is the piece most worth expanding back out** (in generic form — e.g. "the mascot's signature physics" as an abstract section any mascot type can fill in, using Aurora's steam/warmth as the worked example).

6. **A `DEMO_MODE` flag was added** (`backend/config.py`, checked via `backend/core/demo_guard.py`). When `DEMO_MODE=true`, every endpoint that spends API credits or writes to a real external account (image/video generation, the Scout/Director agent runs, Instagram/Meta publishing, Meta ad launches) returns a 403 with an explanatory message. Everything read-only (browsing tools, brand data, existing outputs) stays fully functional. This is what the public deploy is meant to run with — the whole point is that a stranger visiting the live demo can't spend the owner's fal.ai/Anthropic/Meta credits, but can still see and click through the entire UI.

7. **`frontend/src/lib/api.ts` made deploy-topology-agnostic.** It used to hardcode same-origin requests (`BASE = ''`), which only works if frontend and backend are served from one host. Now reads `VITE_API_URL` (empty = old same-origin behavior for local dev via the Vite proxy; set = point at a separately-hosted backend, e.g. frontend on Vercel + backend on Render).

8. **AI-assisted template authoring added to the Static Ads tool.** This is new functionality, not a rename — the original Static Ads tool only ever read a fixed, hand-written list of image prompts from `brand/data/static-ads-prompts.json`; there was no in-app way to generate a new set for a different brand. Avatars and Concept Ads already had a "build a prompt → paste into claude.ai → paste the JSON back → save" pattern; the same pattern was added to Static Ads (`POST /build-prompt`, `/parse-prompts`, `/prompts` in `backend/tools/static_ads/router.py`, plus an `AiTemplateAssist` component in `frontend/src/pages/StaticAds.tsx`). This is the mechanism that actually fulfills "bring your own brand and get an equivalent prompt library" for Static Ads specifically — worth knowing about if extending the same pattern to other tools comes up.

## What's still open / not done

- **Not deployed yet.** The plan is backend → Render (needs a long-lived process; it runs a background scheduler + WebSockets, so serverless doesn't fit) and frontend → Vercel, both free tiers, connected to `github.com/joacoesperon/BrandKitStudio`. This requires the account owner's own logins — no deploy has actually happened from an agent session, only local testing (backend boot, endpoint checks, `npm run build`).
- **No example generated content.** The demo galleries are empty by design (the user chose not to spend API credits generating sample Aurora Coffee images/videos) — a first-time visitor to the live demo will see empty states, not a populated gallery. If that ever feels wrong, revisit.
- **One pre-existing TypeScript error**, unrelated to this work, inherited from the original codebase: `Director.tsx` and `Scout.tsx` have a `Record<string, unknown> as Step`-style cast that `tsc` flags (TS2352). It doesn't block `vite build`. Left alone deliberately — not something this effort touched or was asked to fix.
- **`director-prompt.md`/`scout-prompt.md` depth** — see point 5 above.

## If you're continuing this work

Ask what the actual next goal is before assuming — this handoff describes what happened, not a task queue. But the two most likely next asks, based on how this went, are: (a) walking through the Render/Vercel deploy, or (b) deciding whether to restore more depth to the agent prompts.
