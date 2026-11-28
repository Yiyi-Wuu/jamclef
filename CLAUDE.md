# JamClef

A web app where musicians post a short loop (a "jam") and others record layers on top of it in the browser, and the jam's owner chooses which layers join the mix.

## Rules for Claude

- I write the core timing and latency logic (take alignment, latency calibration). For those, Claude explains approaches and reviews my code.
- Claude never pushes or merges. I review and push everything.
- Explain trade-offs behind each decision.
- Stay on free tiers.

## Layout

- `apps/web`: React, Vite and TypeScript website (Web Audio, AudioWorklet)
- `apps/api`: Fastify API server
- `apps/worker`: background audio jobs (BullMQ and FFmpeg, later)
- `packages/shared`: Zod schemas and types used by all three

## Commands

- `npm install`: install everything
- `npm run check`: format check, lint, typecheck and tests (the same as CI)
- `npm run dev:web` / `dev:api` / `dev:worker`: run one app
- `npm run services:up` / `services:down`: start or stop Postgres, Redis and SeaweedFS (needs Docker running; settings in `.env`, copied from `.env.example`)
- `npm run services:reset`: stop the services and delete their local data
