# Tenvik Platform V2 — page-by-page audit and build order

**Status:** Phase 0 baseline, 2026-12-26. No production code changed by this audit.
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

## 2. Direction (decided here)

1. **One operator workspace.** Dark-first, dense, text-first. One accent
   colour (emerald) for actions and live state only. No decorative gradients,
   no fabricated KPI cards, no sample data.
2. **Customer journeys are separate.** The captive hotspot and subscriber
   portal are light, mobile-first and calm. They use the same brand tokens,
   never the operator density.
3. **TypeScript owns the interface.** Every page, component, design token,
   view model and query hook is TypeScript under `app/` and `components/`.
4. **Go owns new functionality.** Domain rules, workers, network actions and
   other server behaviour belong in Go services. Next.js API routes stay as
   the thin authenticated bridge (session, tenant scope, input shape) and
   must not grow new business rules. Moving an existing API family to Go is
   done one domain at a time behind the same path — not as a big-bang
   rewrite of 150 routes in the same PR as a page redesign.
5. **A page is real or it is not in navigation.** A "planned" screen is
   removed from the sidebar until it reads or writes real data. Old paths
   keep redirecting so bookmarks still work.
6. **Go for the first rebuilds.** The Command centre, Subscribers, Network
   and Usage reads are the first candidates to move their domain logic to Go,
   because they touch routing, VPN and usage state.

## 3. Target navigation (6 groups)

| Group | Areas |
| --- | --- |
| **Overview** | Command centre |
| **Operations** | Subscribers, Customers, Network, Sites, Usage & fair use |
| **Commerce** | Plans & services, Billing & collections, Hotspot studio, Vouchers |
| **Support** | Tickets, Work orders, Messages, Equipment |
| **Insights** | Reports |
| **Settings** | Settings, Integrations, Team & access, Setup guide |

Reports and Settings stay at the end. Setup guide is a first-run flow, not a
configuration page.

## 4. Page-by-page decisions

Action codes: **Rebuild** (same route, new design), **Keep** (design pass
only), **Move** (same page under a new group), **Retire** (no UI; keep a
redirect only while inbound links exist), **Remove** (delete the placeholder),
**Later** (build only when its real feature exists).

### Overview

| Route | Current | Action | Notes |
| --- | --- | --- | --- |
| `/dashboard` | Dashboard, 871 lines | **Rebuild** (Slice 2) | Command centre: live health, real event stream, action queue. No vanity KPIs. |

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
| `/dashboard/reports` | Reports Dashboard, 672 lines | **Rebuild** (Slice 9) | One reports hub with real periods and sources. |
| `/dashboard/analytics` | Analytics, 459 lines | **Merge** (Slice 9) | Fold into Reports; delete the separate nav item. |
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
| **1** | Design foundation + operator shell + 6-group navigation; remove placeholder and alias pages from nav while keeping redirects | tokens, primitives, shell, nav | — |
| **2** | Command centre (`/dashboard`) | page + view components | live summary read API |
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

## 6. First slice to build next

**Slice 1 — design foundation and shell.** No data contract changes:

1. Token layer for the dark operator console and the light customer surface.
2. Shared TypeScript primitives: page header, panel, data table, status pill,
   empty state, toolbar, confirmation, form error.
3. Responsive operator shell with the 6-group navigation above.
4. Mark the 16 placeholder and 15 alias routes hidden in `lib/routes.ts` so
   the sidebar only leads to real pages; keep existing URLs resolving.

Already done on this branch: the four placeholder entries that were visible
in the sidebar (`permission-groups`, `notification-settings`,
`stk-protection`, `advertisements`) are now marked `hidden`. Their pages
still resolve until they are deleted with the matching real feature.

Slice 2 (Command centre) then uses the shell and adds the first Go read API.
