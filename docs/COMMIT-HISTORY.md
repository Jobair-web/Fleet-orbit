# Suggested commit history (48 commits, in build order)

Commit in these batches so the GitHub history reads like the project was
built step by step: UI-approved design → Part 1 → Checkpoint 1 → Part 2 →
docs/deploy. `.env` is gitignored and must never be committed; check
`git status` before the first commit and confirm no `.env` is staged.

Plain messages, no praise words. Example flow:

```bash
git init
git add package.json package-lock.json tsconfig.json next.config.ts postcss.config.mjs eslint.config.mjs vitest.config.ts .gitignore .env.example
git commit -m "init next.js typescript tailwind project setup"
# …continue batch by batch below…
git add -A   # final batch catches anything left
git commit -m "final checks and readme"
```

| # | Commit message | Files to stage |
|---|---|---|
| 1 | `init next.js typescript tailwind project setup` | package.json, package-lock.json, tsconfig.json, next.config.ts, postcss.config.mjs, eslint.config.mjs, vitest.config.ts, .gitignore, .env.example |
| 2 | `add prisma schema with fleet shipment trip models` | prisma/schema.prisma |
| 3 | `add initial database migration` | prisma/migrations/ |
| 4 | `add prisma client singleton and api error helpers` | src/lib/prisma.ts, src/lib/errors.ts, src/lib/utils.ts |
| 5 | `add betterauth config with google login and role fields` | src/lib/auth.ts, src/lib/auth-client.ts, src/app/api/auth/ |
| 6 | `add session helpers with server role checks` | src/lib/session.ts, src/middleware.ts |
| 7 | `add zod validation schemas for all forms` | src/lib/validation.ts |
| 8 | `add capacity rule domain logic and eligibility checks` | src/lib/capacity.ts |
| 9 | `add shipment lifecycle state machine` | src/lib/lifecycle.ts |
| 10 | `add capacity and lifecycle unit tests` | tests/ |
| 11 | `add transactional trip assignment service with row locks` | src/lib/assignment.ts, src/lib/events.ts |
| 12 | `add shipment status pod and trip services` | src/lib/shipment-service.ts |
| 13 | `add account creation helper with betterauth password hashing` | src/lib/accounts.ts, src/lib/demo-accounts.ts, src/lib/serialize.ts, src/lib/trip-include.ts, src/lib/types.ts |
| 14 | `add shipment api with role scoped list and create` | src/app/api/shipments/, src/app/api/customers/, src/app/api/search/ |
| 15 | `add trip assignment api with capacity 422 responses` | src/app/api/trips/ |
| 16 | `add vehicle and driver api with expiry and load data` | src/app/api/vehicles/, src/app/api/drivers/ |
| 17 | `add maintenance notifications audit and user admin api` | src/app/api/maintenance/, notifications/, audit/, users/, me/ |
| 18 | `add dispatch dashboard reports track and simulator api` | src/app/api/dispatch/, dashboard/, reports/, track/, simulator/ |
| 19 | `add graphite orange theme layout and ui primitives` | src/app/globals.css, src/app/layout.tsx, src/components/ui.tsx, Logo.tsx, api.ts |
| 20 | `add app shell with role sidebar search and notification bell` | src/components/AppShell.tsx, src/app/(app)/layout.tsx |
| 21 | `add landing login register google button and forbidden pages` | src/app/page.tsx, login/, register/, forbidden/, not-found.tsx, src/components/GoogleButton.tsx |
| 22 | `add leaflet map component with pin picker` | src/components/Map.tsx |
| 23 | `add assign dialog with live capacity bar` | src/components/AssignDialog.tsx |
| 24 | `add shipment form with map pins and customer picker` | src/components/ShipmentForm.tsx |
| 25 | `add proof of delivery dialog and pdf receipt` | src/components/PodDialog.tsx, receipt.ts |
| 26 | `add role dashboards with kpis charts and alerts` | src/app/(app)/dashboard/ |
| 27 | `add shipment list detail create and edit pages` | src/app/(app)/shipments/ |
| 28 | `add dispatch board with polling and gps simulator toggle` | src/app/(app)/dispatch/, live-map/ |
| 29 | `add vehicle and driver management pages` | src/app/(app)/fleet/ |
| 30 | `add trip list and detail with swap reorder unassign` | src/app/(app)/trips/ |
| 31 | `add driver mobile trip flow with gps sharing` | src/app/(app)/driver/ |
| 32 | `add public tracking page with map timeline and eta` | src/app/track/ |
| 33 | `add maintenance page with start complete flow` | src/app/(app)/maintenance/ |
| 34 | `add reports page with recharts and csv pdf export` | src/app/(app)/reports/ |
| 35 | `add notifications profile and admin users audit pages` | src/app/(app)/notifications/, profile/, admin/ |
| 36 | `add idempotent seed with demo accounts and fleet data` | prisma/seed.ts |
| 37 | `add checkpoint 1 acceptance script` | scripts/checkpoint1.ts |
| 38 | `add database design doc with er diagram` | docs/DATABASE.md |
| 39 | `add readme with setup deployment and demo credentials` | README.md, docs/COMMIT-HISTORY.md |
| 40 | `add ai model gateway with allowlisted providers and fallback rules` | src/lib/ai/gateway.ts |
| 41 | `add grounded agent runner with evidence validation` | src/lib/ai/agent.ts |
| 42 | `add dispatch load fit and maintenance exception logic` | src/lib/ai/dispatch-fit.ts, maintenance-brief.ts, delivery-brief.ts |
| 43 | `add agent quota counters audit table and migration` | src/lib/ai/quota.ts, prisma/schema.prisma, prisma/migrations/20261227120000_ai_agents/ |
| 44 | `add ai agent api routes with role checks` | src/lib/ai/service.ts, src/app/api/agents/ |
| 45 | `add ai agent cards to assign dialog dashboard and shipment detail` | src/components/AgentCards.tsx, AssignDialog.tsx, dashboard/, shipments/[id]/ |
| 46 | `add ai agent tests with mocked provider` | tests/ai-agents.test.ts |
| 47 | `document ai agents setup quota fallback and demo` | README.md, docs/DATABASE.md, .env.example |
| 48 | `final checks and readme` | everything left (`git add -A`, confirm no `.env`) |

After pushing, deploy on Vercel + Neon following the README deployment
section, then run `npx prisma migrate deploy` and `npm run db:seed`
against the Neon database once.
