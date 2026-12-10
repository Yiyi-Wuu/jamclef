# JamClef

A web app where musicians post a short loop (a "jam") and others record layers on top of it in the browser, and the jam's owner chooses which layers join the mix.

## Rules for Claude

- Claude never pushes or merges. I review and push everything.
- Explain trade-offs behind each decision.
- Stay on free tiers.

## Layout

- `apps/web`: React, Vite and TypeScript website (Web Audio, AudioWorklet)
- `apps/api`: Fastify API server
- `apps/worker`: background audio jobs (BullMQ and FFmpeg): checks uploads and makes FLAC copies
- `packages/shared`: Zod schemas and types used by all three

## Commands

- `npm install`: install everything
- `npm run check`: format check, lint, typecheck and tests (CI also runs `test:db`)
- `npm run test:db`: API tests against a real Postgres (needs `services:up`)
- `npm run dev:web` / `dev:api` / `dev:worker`: run one app
- `npm run services:up` / `services:down`: start or stop Postgres, Redis and SeaweedFS (needs Docker running; settings in `.env`, copied from `.env.example`)
- `npm run services:reset`: stop the services and delete their local data
- `npm run admin:grant -w apps/api -- <email>`: make a signed-in user a moderator (`--remove` to undo)
