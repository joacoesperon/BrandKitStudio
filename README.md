# Brandkit Studio

An AI-powered content generation studio for brands: static ads, carousels, reels, and concept ads, plus two research agents (trend scouting and reel scriptwriting) and a Meta Ads Manager integration — all driven by a single, swappable brand identity.

**[Live demo](https://brand-kit-studio.vercel.app/)** — runs in demo mode (see below): browse the UI and every tool, but content generation is disabled so visitors can't spend the deployed API keys. Clone the repo and add your own keys to generate for real.

**Built for and used in production** to run the content pipeline of [**Jess Trading**](https://www.instagram.com/jesstradingbots/) — see [`case-study/jess-trading/`](case-study/jess-trading/) for the real prompt library behind that account.

## What it does

- **Brand** — a single brand identity (voice, visuals, products, mascot, audience avatars) stored as plain files under `brand/`, consumed by every other tool. Swap the brand by editing this folder — no code changes needed.
- **Static Ads / Concept Ads** — generate ad creatives from prompt templates or avatar × format combinations, via fal.ai image models.
- **Carousels / Reels** — turn content briefs into Instagram-ready carousel slides or scripted 9:16 video reels (nano-banana-2/edit + Veo 3.1), with an optional direct-publish to Instagram.
- **Scout** — a research agent that reads what the brand's audience is talking about on Reddit and drafts a week of Instagram post briefs.
- **Director** — a research agent that writes Instagram Reel scripts featuring the brand's mascot.
- **Meta Ads** — bulk-upload creatives and launch (paused) ads on a real Meta ad account.

## Architecture

- **`backend/`** — FastAPI. `backend/core/registry.py` auto-discovers every package under `backend/tools/` and mounts its router at `/api/tools/{id}` — adding a new tool is just adding a new folder. All brand data is read from `brand/` and generated content is written to `outputs/`, both served as static files.
- **`frontend/`** — Vite + React + TypeScript dashboard, one page per tool, talking to the backend over REST + WebSockets (for streaming generation progress).

## Running locally

```bash
cp .env.example .env   # fill in FAL_KEY / ANTHROPIC_API_KEY / etc.
uv venv .venv && uv pip install -r backend/requirements.txt
./run.sh                # backend on :8000, frontend on :5173
```

Each tool's page shows a "not configured" state if its required API key is missing — the app works fine with only some keys set.

## Demo mode

Set `DEMO_MODE=true` to disable every endpoint that spends API credits or writes to a real external account (image/video generation, the Scout/Director agents, Instagram/Meta publishing). Everything else — browsing tools, brand data, existing outputs — stays fully functional. This is what the public deploy runs with.

## Deploying

- **Backend** — any host that runs a long-lived Python process (it holds a background scheduler and WebSocket connections, so serverless doesn't fit). Set `FAL_KEY`, `ANTHROPIC_API_KEY`, `ALLOWED_ORIGINS` (your frontend's URL), and `DEMO_MODE=true` for a public deploy.
- **Frontend** — any static host. Set `VITE_API_URL` to the backend's URL.

## Case study

The app you're looking at is genericized — it ships with a fictional example brand (`brand/`) so anyone can clone it and point it at their own. But it wasn't built as an exercise: it was built for and used to run [Jess Trading](https://www.instagram.com/jesstradingbots/)'s content, end to end — the static ads, the reels, the weekly organic posts.

[`case-study/jess-trading/`](case-study/jess-trading/) has the real, unmodified prompt library from that brand: the full Director and Scout agent prompts, and all 46 static-ad image prompts developed for it. It's the fuller, sharper version of what the generic `brand/` example only sketches out.

## Tech stack

FastAPI · React · TypeScript · Vite · Tailwind · fal.ai (nano-banana-2, Veo 3.1) · Anthropic (Claude, web search) · Meta Graph API
