# Bugbot review rules — Mise AI (`kgreer0210/recipe-gen-app`)

You are reviewing pull requests for **Mise AI**, a private, invite-only family app. Users generate recipes, save them, drag them onto a weekly plan, and build a grocery list. Review the diff against the current repo, not against older specs.

This file is the review contract. Prefer current code plus `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/auth-email-confirmation.md`, `docs/supabase-migrations.md`, and `tests/README.md`. Treat `docs/superpowers/specs/2026-10-28-busy-week-and-meal-style.md`, `.cursor/rules/mise-ai-rules.mdc`, and leftover Stripe/OpenAI wording in `README.md` as historical when they disagree with current code. There is no `GLOSSARY.md` and no `docs/adr/`; do not flag their absence.

Flag real bugs, security issues, Safari breakage, missing tests, and product-rule regressions. Skip nits the tooling already catches (see **Do not flag**).

---

## 1. Stack, names, and standing product rules

### Stack (what the repo actually uses)

- Next.js 16 App Router, React 19, TypeScript (`strict: true` in `tsconfig.json`). Path alias `@/*` → `src/*`.
- Tailwind CSS v4, Motion, Lucide React, Zustand, Sonner.
- Supabase Auth + Postgres with RLS. Browser/server clients in `src/lib/supabase/`. Admin client in `src/lib/supabase/admin.ts`.
- OpenRouter via `chatJson()` in `src/lib/openrouter/chatJson.ts`, with fallback model. Keys stay server-side (`src/lib/openrouter/client.ts` is `server-only`).
- Drag-and-drop: `@dnd-kit/core` in `WeeklyMeals`.
- Tests: Vitest unit, Vitest integration, Playwright e2e. CI: `npx tsc --noEmit`, `npm run test:unit`, and (same-repo PRs only) integration + e2e.
- Lint: `npm run lint` (ESLint + `eslint-config-next`). No Prettier config in this repo.
- Deploy config: `vercel.json` skips Dependabot branch builds. Schema lives in `supabase/migrations/`.

Server Components for data/layout. Client Components (`use client`) for generator, planner, grocery list, Zustand, and browser APIs. API routes live under `src/app/api/`. `src/proxy.ts` refreshes the session and **skips `/api/`**, so each API route must authenticate itself.

### Names and terms

Use these names in review comments:

- Product: **Mise AI**. Tagline in `DESIGN_THEME.md`: “Your Personal AI Chef.”
- User-facing batch planner: **Chef's Week**. Code, routes, tables, and files still say `busy-week` / `BusyWeek*` / `generation_batches`. Do not flag that split.
- Plan: every account is on the **`family`** row in `plan_entitlements`. Caps are safety limits (150 recipes and 300 refinements a week, 10 a minute, 60 an hour, 1M tokens a week, no saved-recipe cap), not product tiers. Old `free` / `plus` / `pro` rows and the `subscriptions` table are unused leftovers.
- Domain types: `Recipe`, `Ingredient`, `WeeklyPlanSlot`, `GroceryListItem`, `CuisineType`, `MealSlot`, `MealStyle`, `ProteinChoice`.
- Week dates are `YYYY-MM-DD` Mondays. `day_of_week` is 0–6 with Monday = 0 (`DAY_LABELS`, `src/lib/week.ts`).
- Auth: login-only. `/signup` is a static invite-only note. Invites and resets go through `/auth/callback` with `token_hash` (`verifyOtp`) so links work across devices. `next` must be a same-origin relative path (`src/lib/auth/safeNextPath.ts`). Failed links go to `/login?error=<code>` (`src/lib/auth/loginNotice.ts`); query text is never shown.
- Usage RPCs: `check_and_increment_usage`, `get_usage_status`, `record_usage_tokens`, plus Chef's Week `begin_busy_week_batch` / `settle_busy_week_batch` / `place_busy_week_dinner`. Weekly counters reset Monday 00:00 in the user's timezone.
- Ingredient pipeline: normalize → fetch profiles → canonicalize → format (`src/lib/grocery/`).
- Production site: `https://www.mise-ai.app`. Agents and tests must not use it.

### Standing rules (always flag)

1. **Secret Key.** Supabase's server-side key is the **Secret Key** (`sb_secret_...`). In review comments, call it the Secret Key. Do not use the legacy `service_role` name for that key. The current env var in this repo is still `SUPABASE_SERVICE_ROLE_KEY` (`src/lib/supabase/admin.ts`, tests, CI). Do not demand a rename of that existing env var. Flag putting the Secret Key in client code, `NEXT_PUBLIC_*`, logs, commits, or PR text. Flag using the admin client for ordinary user-row reads/writes that should go through the user-scoped client and RLS. Current allowed Secret Key uses are usage RPCs, Chef's Week batch bookkeeping, settings lookups that already authenticate the user first, and test setup/cleanup of temporary users.

2. **Invite-only, no Stripe.** Public sign-up is off. There is no `signup()` action. `/signup` must stay a note with no form. Flag any change that reintroduces public signup, a sign-up form, a login “create account” link, Stripe, `/pricing`, checkout, webhooks, plan gating, or paid-tier copy. `/pricing` currently redirects to `/` in `next.config.ts`.

3. **`.coderabbit.yaml`.** Never flag it and never ask anyone to modify it. CodeRabbit is retired; the file is out of scope.

### Don't-touch areas named in the docs

Flag PRs that do any of the following:

- Run, treat as current, or “fix” schema by executing `src/lib/supabase/*.sql`. Those files are historical. New schema goes in `supabase/migrations/`.
- Edit `supabase/migrations/20261028150000_baseline.sql` as if it were a normal forward migration, or add the 15 remote-only production versions into `supabase/migrations/`. The baseline must never run against production.
- Put values in `.env.example`. It lists names only and must stay empty.
- Point tests, scripts, or agent instructions at production (`https://www.mise-ai.app` or the production Supabase project). Use a local stack or a preview branch.
- Run `supabase/seed.sql` against production. Seed logins are fake local data.
- Remove the `nextjs-agent-rules` block that `next dev` appends to `AGENTS.md`.
- Change production through the SQL editor. Schema changes go through a migration file.

`EXPO_MOBILE_PARITY_GUIDE.md` is a sample client. The Next.js app does not read `EXPO_PUBLIC_*`. Do not require Expo parity unless the PR claims to change the mobile contract (API routes accept cookie or `Authorization: Bearer`).

---

## 2. Safari on macOS and iOS

Everything user-facing must work in Safari on macOS and iOS. Playwright e2e is Chromium-only (`playwright.config.ts`); do not flag the missing WebKit project. Still flag WebKit bugs in the diff.

Flag these known trouble spots when the PR adds or changes them:

- **Date/time inputs and parsing.** `<input type="date">` / `type="time"` / `datetime-local` (iOS picker and empty-value behavior differ). `new Date('2026-01-01 10:00')` and other non-ISO strings (Safari → Invalid Date). Bare `new Date('YYYY-MM-DD')` for local display (UTC midnight, previous day in US timezones). Calendar math should use `src/lib/week.ts` (`parseYmd`, `addDaysToYmd`, `getZonedYmd`, `getWeekStart`). “Today” comes from the user's saved timezone, not the device clock in UTC. Chef's Week uses day chips, not a date input.
- **Viewport height.** New full-screen UI using `100vh` / `h-screen` / `min-h-screen` where the iPhone URL bar clips content. Prefer `100dvh` / `svh`. Existing shells already use `dvh` (`ModalShell`, generator, cook mode). Pad bottom sheets with `env(safe-area-inset-bottom)` so actions stay above the home indicator and `MobileNav`.
- **`backdrop-filter`.** Flag `backdrop-filter` without a `-webkit-backdrop-filter` prefix. `src/app/globals.css` currently sets `backdrop-filter` on `.market-nav` and `.market-mobile-nav` with no prefix; flag new copies of that pattern. Tailwind `backdrop-blur-*` is the existing component pattern.
- **Flex `gap`.** Flag layout that depends on flex `gap` with no fallback if the PR targets older iOS Safari.
- **Media autoplay.** `<video>` / `<audio>` autoplay without `muted` and `playsinline`.
- **Storage.** `localStorage`, `sessionStorage`, and IndexedDB can throw or be empty in Safari Private mode. Flag unguarded access. `src/hooks/useBusyWeek.ts` wraps `sessionStorage` in try/catch; `GroceryList` and `WeeklyMeals` currently call `localStorage` without a guard — flag new unguarded writes, and flag treating storage as the source of truth. Do not keep Chef's Week batch state only in storage; recover from the server.
- **Regex lookbehind.** `(?<=...)` / `(?<!...)` on older Safari.
- **Newer APIs without fallback.** `structuredClone`, `Object.groupBy` / `Map.groupBy`, `Promise.withResolvers`, new `Set` methods, Popover API, CSS anchor positioning, `field-sizing`, View Transitions. The busy-week spec's Safari 17 floor is historical guidance for that feature; still flag APIs that fail on current iOS Safari with no fallback.
- **`position: sticky` inside overflow containers.** Sticky nav exists (`Navigation`); flag sticky elements placed inside `overflow: auto/scroll/hidden` ancestors.
- **Smooth scroll.** `scroll-behavior: smooth` / `scrollIntoView({ behavior: 'smooth' })` without checking Safari behavior, especially inside overflow panels.
- **`:has()`.** Do not assume `:has()` works; flag layouts that break when it does not.
- **Clipboard.** `navigator.clipboard` needs a user gesture and a secure context. Flag clipboard writes outside click/tap handlers. Share flow lives in `src/lib/share/recipeShareText.ts`.
- **dnd-kit on iOS.** `WeeklyMeals` currently registers only `MouseSensor`. Flag planner drag-and-drop that still has no `TouchSensor` / `PointerSensor` (or equivalent) so iPhone users can drag. Flag touch sensors with no activation constraint that steal scroll.
- **iOS form zoom.** Inputs under 16px font size cause Safari to zoom on focus.
- **ITP / cookies.** Auth is the first-party Supabase SSR cookie. Flag third-party cookies or cross-site fetches for session. API calls from the web app should stay same-origin.
- **Long requests.** iOS Safari can drop in-flight `fetch` when the tab is backgrounded. Chef's Week must resume via `GET /api/busy-week/[batchId]`, not by POSTing again.

Also flag user-facing UI that ignores `prefers-reduced-motion` when adding Motion animations.

---

## 3. Tests (TDD)

Every behavior change needs a test in the existing suites. Flag PRs that change behavior without adding or updating tests. Documentation-only, comment-only, and formatting-only PRs do not need tests.

Where tests go:

- **Unit (Vitest, no network):** `tests/unit/**/*.test.ts`. Config: `vitest.config.ts`. Command: `npm run test:unit` (`npm test`). Use this for grocery/ingredient rules, week helpers, prompts, auth helpers, and API route handlers with mocked boundaries (`tests/unit/generate-recipe-route.test.ts`, `busy-week-route.test.ts`, `chat-json.test.ts`).
- **Integration (Vitest + Supabase):** `tests/integration/**/*.test.ts`. Config: `vitest.integration.config.ts`. Command: `npm run test:integration`. Temporary Auth users, real RLS/RPC behavior, cleanup after each run. Needs Supabase env vars. Never production.
- **E2e (Playwright, Chromium):** `tests/e2e/**/*.spec.ts`. Config: `playwright.config.ts` (`baseURL` `http://127.0.0.1:3000`). Command: `npm run test:e2e`. Stub `/api/generate-recipe`, `/api/rate-limit`, and Chef's Week network calls. Do not call live OpenRouter. Cover the user journey, including the invite-only `/signup` note already asserted in `tests/e2e/critical-paths.spec.ts`.

Match the layer to the change: pure rules → unit; RLS, RPCs, cascades → integration; login, generate, plan, grocery journeys → e2e. Flag tests that hit production, commit secrets, or skip cleanup of temporary users.

---

## 4. Security and data

- **No secrets** in code, commits, logs, screenshots, or PR text. That includes the Secret Key, OpenRouter keys (`OPEN_ROUTER_API_KEY` / `OPENROUTER_API_KEY`), and `.env.local` values. `.env.example` stays empty.
- **No production writes** from code, scripts, migrations applied by the PR author, or tests. Production (`https://www.mise-ai.app` and the production Supabase project) is changed only by reviewed migrations after merge. Flag `supabase link` / `db push` / `db pull` / `migration repair` aimed at production. Flag seed or test users created on production.
- **Migrations must be reversible.** Each new file in `supabase/migrations/` needs a down/rollback path or a documented revert in the migration header (see the `ROLLBACK:` block in `20261102120000_family_plan_safety_caps.sql`). Flag irreversible drops of user data with no revert notes. Prefer idempotent SQL (`if not exists`, `or replace`, `on conflict`) as `docs/supabase-migrations.md` asks.
- **RLS stays enabled** on user tables. Baseline enables RLS on `grocery_list`, `ingredient_unit_profiles`, `mobile_waitlist`, `pantry_items`, `plan_entitlements`, `recipes`, `subscriptions`, `user_settings`, `user_usage_counters`, and `weekly_plan`. `generation_batches` has RLS; users select only their own rows. Flag `disable row level security`, policies that are not scoped to `auth.uid()` / `user_id`, or new user tables without RLS. Users may only touch rows where `user_id` is their UUID.
- **API auth.** `src/proxy.ts` does not protect `/api/*`. Flag new or changed API routes that skip `getAuthenticatedUser` (cookie or Bearer) and a 401 when there is no user. Current authenticated routes: `/api/generate-recipe`, `/api/refine-recipe`, `/api/rate-limit`, `/api/busy-week`, `/api/busy-week/[batchId]`, `/api/user/settings`, `/api/user/settings/timezone`. `/auth/callback` is the public email-link handler; flag open redirects if `safeNextPath` is bypassed.
- **AI routes** must check usage before calling OpenRouter, must not double-count a single call, and must keep model keys on the server. Chef's Week reserves usage up front and refunds failed picks; flag client-only enforcement.
- **Admin bypass** is `ADMIN_USER_ID` / `NEXT_PUBLIC_ADMIN_USER_ID`. Flag a bypass that trusts a client-supplied user id.
- **CORS** on `/api/:path*` is for the mobile client (`next.config.ts`). Flag widening it in a way that exposes authenticated responses to arbitrary browser origins without a clear need.
- Do not log emails, tokens, recipe contents beyond what a failure needs, or Secret Key material. `getAuthenticatedUser` currently logs auth outcomes; flag new logs that print tokens or keys.

---

## 5. Do not flag

Do not comment on:

- Formatting, quote style, semicolons, trailing commas, or whitespace. This repo has no Prettier config; do not invent one.
- Lint issues ESLint already reports (`npm run lint`, `eslint-config-next` core-web-vitals + typescript).
- Type errors `tsc --noEmit` / `strict` already catch, unless the PR weakens types (`any`, `@ts-ignore`, `@ts-expect-error`) to hide a real bug.
- Import order, unused-import style, or path-alias preference, unless an import pulls a server-only module into a Client Component or exposes a secret.
- Naming preferences that are not in the docs (including `busy-week` vs “Chef's Week”, and the existing `SUPABASE_SERVICE_ROLE_KEY` env var name).
- Dependabot / Renovate lockfile churn, `package-lock.json` noise, and grouped weekly dependency PRs. `.github/dependabot.yml` pauses version updates (`open-pull-requests-limit: 0`); security updates can still appear. Do not review lockfile diffs unless application code changed with them.
- Missing `GLOSSARY.md` or `docs/adr/`.
- Missing Playwright WebKit project.
- Historical Stripe, pricing, or paid-plan text in old specs, as long as the PR does not revive those features.
- `.coderabbit.yaml`.
- The TypeScript 7 / `typescript-6` ESLint preload workaround documented in `AGENTS.md`, unless the PR breaks lint.
- Pre-existing Safari issues the PR does not touch (for example current `MouseSensor`-only planner DnD, or unprefixed `backdrop-filter` in `globals.css`), unless the PR edits that code.

If the PR is clean, say so briefly.
