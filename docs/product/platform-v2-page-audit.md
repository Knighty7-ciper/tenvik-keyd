# Tenvik Platform V2 — page-by-page audit and build order

**Status:** Phase 0 baseline 2026-12-26; redesign direction updated 2026-12-28.
**Baseline:** `KyleBrian/tenvik-keyd` `main` at `b6c94c2`.
**Working branch:** `feat/tenvik-platform-experience-v2`.
**Related plan:** `docs/product/experience-v2-architecture-and-design-plan.md`.

This audit replaces guesswork with the real route tree. It decides what to
keep, redesign, merge or retire, and the order to rebuild the platform.

## 1. Verified baseline

| Item | Count |
| --- | --- |
| Page files (`app/**/page.tsx`) | 95 |
| Dashboard page files | 61 (59 route-registry entries) |
| Dashboard pages that are only `redirect()` aliases | 15 |
| Dashboard pages that are only static "Status: planned/partial" text | 16 |
| API route files (`app/api/**/route.ts`) | 150 |
| Portal page files | 11 |
| Route registry (`lib/routes.ts`) | 1,084 lines; 8 nav groups |

The sidebar has 8 groups with odd bedfellows: **Router Settings** holds 9
visible pages (IP Pools, Hotspot portal, Usage & FUP, Equipment & stock,
Sites, Access accounts, Manage Routers), **Communication** holds Vouchers,
and **System Config** holds Setup guide and Advertisements.

About half of the dashboard route files (31 of 61) show nothing real: 15 are
redirects from old layouts and 16 are static "Status: planned" or
"Status: partial" pages. Both sets sit in navigation and look like product
surfaces when they are not. That is the first thing to fix.

## 2. Direction (updated 2026-12-28)

1. **An internet-service workspace for office staff and technicians.**
   Light-first service-desk look: cool white pages, white rounded cards,
   navy ink and one clear blue for actions. Signal green, amber and red are
   only for status. Dark mode is deep navy with the same accents. Short,
   plain words. No internal jargon, no long explanations, no cohort, churn
   or vanity charts, and no fabricated KPIs or sample data.
2. **Tasks first.** Home opens with the jobs staff do every day: add a
   subscriber, book an installation, take a payment, open a ticket and
   check routers. Counts use plain labels and status words such as
   "Working", "Offline" and "Not checked".
3. **Customer journeys are separate.** The captive hotspot and subscriber
   portal are light, mobile-first and calm. They use the same brand tokens,
   never the operator density.
4. **TypeScript owns the interface.** Every page, component, design token,
   view model and query hook is TypeScript under `app/` and `components/`.
5. **Go owns new functionality, when there is a real caller.** Domain rules,
   workers, network actions and other server behaviour belong in Go
   services. Next.js API routes stay as the thin authenticated bridge. Do
   not add a Go admin endpoint before the deployed web app has a service URL
   and token to call it; no dead or unverified endpoints.
6. **A page is real or it is not in navigation.** A "planned" screen is
   removed from the sidebar until it reads or writes real data. Old paths
   keep redirecting so bookmarks still work.

## 3. Target navigation (5 groups)

| Group | Areas |
| --- | --- |
| **Daily work** | Home, Subscribers, Customers, Installations, Tickets, Messages |
| **Money** | Invoices, Packages, Hotspots, Vouchers |
| **Network** | Routers, Sites, IP pools, Usage, Equipment |
| **Reports** | Reports |
| **Admin** | Staff, Settings, Integrations, Setup guide |

All groups stay open in the sidebar; staff should not hunt inside collapsed
sections. Reports and Admin stay at the end. Setup guide is a first-run flow,
not a configuration page.

## 4. Page-by-page decisions

Action codes: **Rebuild** (same route, new design), **Keep** (design pass
only), **Move** (same page under a new group), **Retire** (no UI; keep a
redirect only while inbound links exist), **Remove** (delete the placeholder),
**Later** (build only when its real feature exists).

### Overview

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard` | Dashboard, 871 lines | **Rebuilt** (Slice 2) | Home: quick actions, at-a-glance live counts, plain needs-attention list, router status and recent activity. |

### Operations — Subscribers

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/subscribers` | PPPoE Users, 483 lines | **Rebuild** (Slice 3) | Rename to Subscribers. One table, one filter bar, row actions. |
| `/dashboard/subscribers/new` | Add user, 89 lines | **Rebuild** (Slice 3) | Same flow, lighter form. |
| `/dashboard/subscribers/[id]` | User detail, 641 lines | **Rebuild** (Slice 3) | Subscriber + service + billing + usage in one frame. |
| `/dashboard/pppoe-users` | 16-line redirect | **Retire** | Keep redirect, drop from nav. |
| `/dashboard/pppoe-users/new` | 6-line redirect | **Retire** | Same. |
| `/dashboard/pppoe-users/[id]` | 11-line redirect | **Retire** | Same. |
| `/dashboard/subscriptions` | 6-line redirect | **Retire** | Same. |
| `/dashboard/user-import` | "Status: planned" | **Remove** | Import belongs inside Subscribers when built. |
| `/dashboard/user-groups` | "Status: planned" | **Remove** | Groups are not a product concept; roles cover it. |
| `/dashboard/user-activity` | "Status: planned" | **Later** | Real data lives in audit logs; surface under Reports if needed. |

### Operations — Customers

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/customers` | Customer timeline, 271 lines | **Rebuild** (Slice 3) | Customer identity and support context; share one model with Subscribers. |
| `/dashboard/messages` | Chat Inbox, 252 lines | **Move** (Slice 8) | Support conversations, not a top-level "Communication" group. |

### Operations — Network

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/network` | Manage Routers, 68 lines | **Rebuild** (Slice 4) | Router list, health, reachability, safe read actions. |
| `/dashboard/network/routers` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/sites` | Sites, 47 lines | **Rebuild** (Slice 4) | Sites as the parent of routers and subscribers. |
| `/dashboard/sites/[id]/subscribers` | 224 lines | **Keep** (Slice 4) | Filtered subscriber view at a site. |
| `/dashboard/sites/manage` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/network-operations` | IP Pools, 66 lines | **Move** (Slice 4) | Network → IP pools. |
| `/dashboard/ipam` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/accounts` | Access accounts, 439 lines | **Move** (Slice 4) | Network → Access accounts. |
| `/dashboard/access` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/provisioning` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/equipment` | Equipment & stock, 428 lines | **Move** (Slice 8) | Support → Equipment. Not a router setting. |
| `/dashboard/inventory` | Redirect | **Retire** | Keep redirect. |

### Operations — Usage & fair use

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/usage` | Usage & FUP, 838 lines | **Rebuild** (Slice 7) | Show source timestamp, gaps, billing boundary, policy and applied result. |

### Commerce — Plans & services

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/plans` | Billing Plans, 162 lines | **Rebuild** (Slice 6) | One authoritative catalogue. |
| `/dashboard/plans/new` | New Plan, 42 lines | **Rebuild** (Slice 6) | Same form primitives. |
| `/dashboard/plans/[id]` | Edit Plan, 76 lines | **Rebuild** (Slice 6) | Same. |
| `/dashboard/plans/pricing` | "Status: planned" | **Remove** | Pricing is part of the plan editor. |

### Commerce — Billing & collections

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/billing` | Customer Invoices, 37 lines | **Rebuild** (Slice 5) | Billing & collections: invoices, payments, balances, exceptions. |
| `/dashboard/invoices` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/payments` | Redirect | **Retire** | Keep redirect. |
| `/dashboard/payments/collect` | Redirect | **Retire** | Keep redirect (action moves into Billing). |
| `/dashboard/arrears` | Redirect | **Retire** | Keep redirect (becomes a Billing view). |
| `/dashboard/profitability` | Redirect | **Retire** | Keep redirect; report lives in Reports. |
| `/dashboard/payment-methods` | "Status: planned" | **Remove** | Not a page; channel settings belong in Settings/Billing later. |
| `/dashboard/refunds` | "Status: planned" | **Remove** | A Billing action, not a screen. |
| `/dashboard/reconciliation` | "Status: planned" | **Remove** | A Billing view when real. |
| `/dashboard/stk-protection` | 29 lines, static "Status: partial" | **Remove** | Guard logic lives in the payment API; surface it in Billing/Settings only when it is configurable. |

### Commerce — Hotspot studio & vouchers

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/hotspot` | Hotspot portal, 125 lines | **Rebuild** (Slice 10) | Branding, package presentation, payment configuration, live preview separated. |
| `/dashboard/vouchers` | Prepaid vouchers, 287 lines | **Move** (Slice 10) | Under Hotspot studio as the voucher inventory. |

### Support

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/tickets` | 64 lines | **Rebuild** (Slice 8) | Tickets with customer impact context. |
| `/dashboard/work-orders` | 256 lines | **Rebuild** (Slice 8) | Field work with site/router link. |
| `/dashboard/messages` | 252 lines | **Rebuild** (Slice 8) | Conversations, merged with the old "Communication" group. |
| `/dashboard/equipment` | 428 lines | **Move** (Slice 8) | Equipment & stock. |

### Retired communication placeholders

These four are "Status: planned" pages under the old Communication/System
Config groups. Remove them from navigation and delete the page when the real
feature lands as one "Notifications & templates" settings screen.

| Route | Action |
| --- | --- |
| `/dashboard/announcements` | **Remove** |
| `/dashboard/email-templates` | **Remove** |
| `/dashboard/sms-templates` | **Remove** |
| `/dashboard/notification-settings` | **Remove** |
| `/dashboard/advertisements` | **Remove** (portal ads belong to Hotspot studio later) |

### Insights — Reports

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/reports` | Reports Dashboard, 672 lines | **Rebuilt** (Slice 2) | Practical 30-day totals, package sales, recent payments and three spreadsheet downloads. No cohorts or churn charts. |
| `/dashboard/analytics` | Analytics, 459 lines | **Retired** (Slice 2) | Redirects to Reports and is hidden from navigation. |
| `/dashboard/reports/revenue` | "Status: planned" | **Remove** | Becomes a Reports tab when built. |
| `/dashboard/reports/usage` | "Status: planned" | **Remove** | Same. |
| `/dashboard/reports/network` | "Status: planned" | **Remove** | Same. |

### Settings

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard/settings` | System Configuration, 297 lines | **Rebuild** (Slice 9) | Keep only settings that change real behaviour. |
| `/dashboard/integrations` | API & webhooks, 328 lines | **Keep** (Slice 9) | Settings → Integrations. |
| `/dashboard/system-users` | User Management, 36 lines | **Rebuild** (Slice 9) | Team & access. |
| `/dashboard/system-users/new` | New System User, 33 lines | **Keep** (Slice 9) | Same flow. |
| `/dashboard/permission-groups` | "Status: planned" | **Remove** | Roles are defined in `lib/routes.ts`; make groups real later or drop the idea. |
| `/dashboard/setup` | Connect flow, 44 lines | **Rebuild** (Slice 1/2) | Guided, resumable setup; candidate for a top-level `/onboarding` later. |

### Public and customer pages

| Area | Files | Action |
| --- | --- | --- |
| `/`, `/pricing`, `/contact`, `/docs`, `/privacy`, `/terms` | 6 | Keep; outside operator redesign. |
| `/login`, `/sign-in`, `/sign-up`, `/organisations/*`, `/workspaces/*`, `/invitations/*`, `/email-change`, `/desktop` | account flows | Keep routes; align with the new token system in a later slice. |
| `/hotspot`, `/hotspot/[tenant]` | captive portal | Rebuild (Slice 11): voucher first, payment only when enabled. |
| `/portal/*` (11 pages) | subscriber self-service | Rebuild (Slice 11) on light shared foundations. |

## 5. Build order

| Slice | Scope | TypeScript | Go |
| --- | --- | --- | --- |
| **0** | This audit; branch; baseline | — | — |
| **1** | Design foundation + operator shell + 5-group plain-language navigation; remove placeholder and alias pages from nav while keeping redirects | tokens, primitives, shell, nav | — |
| **2** | Home (`/dashboard`) and practical Reports | page + view components + report exports | — |
| **3** | Subscribers, subscriber detail, Customers | pages + components | subscriber domain reads/actions |
| **4** | Network, sites, IP pools, access accounts | pages + components | router/site read actions |
| **5** | Billing & collections | page + components | billing reads/actions |
| **6** | Plans & services | pages + components | plan catalogue API |
| **7** | Usage & fair use | page + components | usage summary API |
| **8** | Tickets, work orders, messages, equipment | pages + components | support APIs |
| **9** | Reports, settings, integrations, team | pages + components | reporting APIs |
| **10** | Hotspot studio + vouchers | pages + components | hotspot/voucher APIs |
| **11** | Hotspot portal + subscriber portal | mobile-first components | portal APIs |

Each slice must pass `pnpm typecheck`, lint, the existing tests, and a
production build. No slice may present planned work as working UI, and no
slice claims live router or payment behaviour without real evidence.

## 6. Redesign pass — 2026-12-28

Replaces the earlier dark "command centre" pass. What is now in the tree:

- **Palette and shared surfaces.** `app/globals.css` now uses cool white
  surfaces, navy ink, blue accent and navy dark mode for both the semantic
  `platform-*` tokens and the older `zinc`/`emerald`/`amber`/`rose` ramps.
  `components/ui.tsx` cards and stat strips and `components/platform/ui.tsx`
  panels are rounded cards, so old pages pick up the new look without a
  page-by-page rewrite. Light is the default everywhere; dark is remembered.
- **Shell and navigation.** `components/app-shell.tsx` and
  `components/console/mobile-nav.tsx` show the Tenvik mark, workspace
  switcher, search, "Add subscriber" button and always-open groups. Labels
  are plain: Home, Subscribers, Customers, Installations, Tickets, Messages,
  Invoices, Packages, Hotspots, Vouchers, Routers, Sites, IP pools, Usage,
  Equipment, Reports, Staff, Settings, Integrations, Setup guide.
- **Home (`/dashboard`).** `lib/console/home.ts` + `components/console/home.tsx`
  replace the command centre. They read only what the screen shows and only
  for areas the role can open. Quick actions cover adding a subscriber,
  booking an installation, taking a payment, opening a ticket and checking
  routers. Reports (`/dashboard/reports` + `lib/console/reports.ts`) show
  30-day practical totals, package sales, recent payments and CSV downloads
  for subscribers, payments and unpaid bills. `/dashboard/analytics` now
  redirects to Reports and is hidden.
- **Removed in review.** The unused Go
  `GET /v1/admin/tenants/{tenantId}/network-summary` endpoint, its reader
  interface, store query, model, tests and README note were removed: the
  page never called it, it was not tested against Postgres, and it returned
  relay IP and port while its comment said it returned no relay targets.
  Unused fields from the old command-centre read went with it. The unused
  `components/billing/plan-economics-section.tsx` was removed after Invoices
  dropped that section.
- **Still to rebuild** in later slices: Invoices sections, Packages, Hotspots,
  Vouchers, Routers, Sites, Usage, Equipment and Admin pages; placeholders
  still hidden. Installations, Tickets and Messages were rebuilt in the pass
  below. The old
  `components/ui.tsx` kit remains in use until each page is migrated; the
  `/api/analytics/*` and advanced report export names remain for existing
  callers only.

Checks for this pass: `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm build`. A real database/browser check of Home and Reports is still
needed where Postgres is available.

### Subscriber and customer pass — 2026-12-28

- **Subscribers list** (`/dashboard/subscribers`): rebuilt on Platform V2
  primitives with four plain summary cards (On now, Active, Ends in 4 days,
  Expired), a single filter bar, a compact table and phone cards. The
  trial/paused/status labels now match the real subscription state, and the
  old twenty-metric wall (`components/subscriber-health.tsx`,
  `lib/console/metrics.ts`) is deleted. Row actions are plain Pause and
  Resume buttons.
- **Add subscriber** (`/dashboard/subscribers/new`): rebuilt form with four
  short sections, a "For technicians" fold for network settings, a show or
  hide password control, and a success panel with copy, open and add-another
  actions. Field names and API contract are unchanged. `POST /api/subscribers`
  now requires `manageSubscribers`, and `GET` is limited to roles that can
  open subscribers or billing.
- **Subscriber detail** (`/dashboard/subscribers/[id]`): rebuilt as Summary,
  Bills, Connection and Edit tabs. Edit, danger-zone and login actions only
  show for staff who can manage subscribers. Bills and payment queries are
  only read and shown when the role has `viewBilling` (technicians no longer
  see billing data through this page). The missing-access-account form now
  keeps a fixed hotspot login type.
- **Customers** (`/dashboard/customers`): rebuilt picker and detail view with
  contact facts, four plain totals, an internet-services panel that links to
  each subscriber account, and a History panel with notes at the top. Long
  history folds after 20 events. `listCrmCustomers` now filters by `tenantId`
  in the query as well as row-level security, and customer facts include the
  service list.
- **Shell fixes found in review:** the workspace switcher is back on phones;
  workspace menu and profile Settings links only show pages the role can open;
  the top-bar Add subscriber button hides on narrow screens to leave room for
  search; the workspace search shortcut hint hides on phones.

### Review fixes and Installations, Tickets, Messages pass — 2026-12-28

- **Subscribers list:** search, status, site, connection type and
  staff/billable filters now run in SQL, so subscribers older than the newest
  100 are still found. Summary cards count the whole set; the list says when
  it is showing the first 100 of a larger match.
- **Subscriber detail:** `Owes` comes from an aggregate over all open and
  overdue bills, not the ten shown in the table. `Bills` counts exclude
  draft and void invoices. Billing queries carry explicit tenant filters.
- **Add subscriber:** the free-trial checkbox starts off, and the trial and
  staff choices reset after a successful save so the next subscriber starts
  as a normal paid service. The success panel no longer says the password is
  shown once, because admin and manager can reveal it on the detail page.
- **Customers:** payment events, money totals, plan prices and notification
  bodies are removed from the data sent when the role lacks `viewBilling`.
  `Owes` counts only open and overdue invoices. A malformed customer id in
  the URL shows "Customer not found" instead of failing the page. The picker
  says when it is showing the first 50 and prompts a search.
- **Installations** (`/dashboard/work-orders`): rebuilt on Platform V2
  primitives with four summary cards (Open, Scheduled, On the road,
  Completed), status and mine filters, a book-a-visit form and visit rows
  with assign and move actions. Browser-local visit times convert to ISO
  before saving; stored times display in East Africa Time. The create form
  omits an unassigned technician instead of sending an empty id, and the
  active status filter is validated. Cancelled subscriptions are excluded
  from booking targets.
- **Tickets** (`/dashboard/tickets`): rebuilt with summary cards, search and
  status filters, plain ticket rows, and a new "Open a ticket" form that
  posts to the existing resource route. Status, priority and assignee changes
  save from each ticket. Ticket reads now carry an explicit tenant filter.
- **Messages** (`/dashboard/messages`): rebuilt as a conversation list and
  selected thread. Opening or refreshing the page no longer marks every
  customer message read. Staff mark a thread read on purpose, or a reply
  marks the messages it answers as read. Replies trim and validate the body;
  read and reply actions return to the selected customer.
- **Blank MikroTik password:** a freshly reset RouterOS account with
  username `admin` and no password is now treated as a real credential.
  Stored blank passwords are encrypted like any other password, a new router
  form defaults the username to `admin`, and consumers check `password ===
  null` instead of truthiness. This covers router detail, worker probes,
  usage sync, DHCP, queues, walled garden, apply, sessions, connection,
  router target and billing workers. Unit tests cover encrypted blank
  credentials and a RouterOS login sentence that sends `=name=admin` with an
  empty `=password=`.
- **Not verified live:** the cloud VM has no LAN interface (only loopback and
  a `/32` cloud Ethernet address), so it cannot scan for or reach the user's
  MikroTik. No Postgres database or signed-in browser session was available
  in this VM. Unit and route tests pass; real-hardware and signed-in browser
  checks are still needed.

### Second review and preview attempt — 2026-12-28

- **Messages:** replying or marking read from page 2 now returns to page 2
  with the same conversation selected. The page number is clamped so an
  invalid value cannot break the query.
- **Installations:** the summary cards respect "Only my visits", and the
  phone card links to the customer when there is no subscription id.
- **Tickets:** the Done card stays highlighted for Resolved and Closed
  filters, and card links keep the search text.
- **Visible placeholder removed:** `/dashboard/system-users` and
  `/dashboard/system-users/new` redirect to the Staff section of Settings
  instead of showing "Status: partial/planned" pages. The Staff list on the
  landing page no longer says "Team portrait to be added."
- **Fake RouterOS test:** `lib/network/mikrotik-blank-password.test.ts`
  encrypts a blank password, reads it through `readRouterPassword`, logs in
  to a local fake RouterOS server with `admin` and an empty password, and
  reads system resource and identity data. It needs no database.
- **Preview:** the dev server renders the public home and sign-in pages. A
  request for `/dashboard` redirects to `/login?next=/dashboard`, because
  this VM has no Postgres database or signed-in session. The signed-in
  console still needs a real database and login for visual review.
- **Still to finish:** the visible legacy screens for Invoices, Packages,
  Hotspots, Vouchers, Routers, Sites, IP pools, Usage, Equipment, Settings,
  Integrations and Setup guide still use the older component kit. They pick
  up the new palette, but they are not yet rebuilt on the Platform V2
  primitives. Hidden planned pages also still exist as files.

### Third pass — remaining visible pages, Staff and placeholder cleanup — 2026-12-28

- **Shared kit compatibility:** `components/ui.tsx` is now a thin layer over
  the Platform V2 primitives. `Card` renders `Panel`, `PageHeader` renders
  the Platform V2 header, `EmptyState` renders the Platform V2 empty state,
  `Badge` renders `StatusPill`, and `Table`, `Button`, `Input`, `Select`,
  `Textarea`, `Stat`, `Kpi` and `StatStrip` use the `platform-*` tokens.
  Remaining visible screens (Hotspots, Vouchers, Routers, Sites, Usage,
  Equipment, Services, Integrations and Setup guide) pick up the Platform V2
  shapes without changing their forms or API calls.
- **Billing:** the page now has one header, "Billing", and the Invoices,
  Payments and Arrears sections use section headings instead of three more
  page headers.
- **Packages:** the list is rebuilt on `PageHeader`, `Panel`, `DataTable` and
  `StatusPill`. The new and edit pages use `Panel`.
- **Addressing & provisioning:** rebuilt with the Platform V2 header and
  section tabs.
- **Staff:** `/dashboard/system-users` is a real staff screen again. It lists
  members with role controls and a remove action, shows invitations with a
  revoke action, and has an invite form that returns a one-time link. Changes
  use the existing `/api/organisations/[slug]/members` and `/invites`
  endpoints. Only roles with `manageStaff` can change staff; the last active
  administrator is protected in the UI and by the API. Settings links to this
  screen instead of repeating an older staff table.
- **Hidden placeholders removed:** advertisements, announcements, email
  templates, notification settings, payment methods, plan pricing,
  reconciliation, refunds, reports/revenue, reports/usage, reports/network,
  SMS templates, STK protection, user activity, user groups, user import and
  permission groups were deleted from `app/dashboard` and removed from
  `lib/routes.ts`.
- **Review fixes:** `pendingInvitations` now returns only pending invitations,
  so accepted and revoked links no longer appear on the Staff screen or the
  workspace members page. The compatibility Table centres its empty state,
  Button variants no longer conflict, Panel merges body padding overrides,
  and Settings uses the same membership source as the Staff screen. The role
  summary now matches the permission matrix.
- **Checks:** typecheck, lint, tests and the production build pass. The test
  suite reports 380 unit tests, 8 desktop tests, 14 passing script tests
  (1 skipped) and the route check passes with 78 pages and 150 API handlers.
  Signed-in visual checks still need a Postgres database and login, which are
  not available in this VM.
