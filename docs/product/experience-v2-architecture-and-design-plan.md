# Tenvik Platform Experience V2 — Architecture and Design Plan

**Status:** Working plan; implementation is staged behind reviewable pull requests.  
**Repository:** `KyleBrian/tenvik-keyd`  
**Base:** `main`  
**Working branch:** `feat/tenvik-platform-experience-v2`  
**Design workspace:** MagicPath project `480739644795944960` (private)

## 1. Product outcome

Deliver one coherent ISP operating platform, not a collection of disconnected screens or mini-apps. The operator experience must make network state, subscriber service, billing and customer support understandable from one workspace. The customer-facing captive hotspot and subscriber self-service experiences remain distinct journeys, sharing a brand system without sharing the operator's complexity.

The work must preserve existing real workflows and data contracts. No demo customers, fake packages, fabricated KPIs, placeholder transactions presented as real, or hard-coded success states.

## 2. Verified baseline and current blockers

**Existing architecture documents remain authoritative for network execution and acceptance.** This experience plan does not replace or fork `docs/tenvik-cloud-network-architecture-roadmap.md`, `docs/real-network-acceptance-architecture-plan.md`, `docs/network/local-routeros-connector-runtime.md`, or `docs/network/local-routeros-connector-design.md`. Before changing a network contract, update the relevant source document and its tests. The new plan owns the product information architecture, experience system and cross-screen migration sequence only.

The current architecture roadmap describes Auth0-backed staff sessions and PostgreSQL through Prisma, with Supabase-hosted PostgreSQL in the hosted deployment context. Treat identity provider and database hosting as separate boundaries; do not casually replace or conflate them during a UI redesign. Confirm the live deployment configuration before changing auth flows.

Repository inspection confirms a Next.js 15 / React 19 / TypeScript application, Prisma-backed data access, Supabase-oriented hosted deployment context, Android Capacitor packaging and an Electron desktop client. The existing global stylesheet defines theme ramps and focus treatment. The current global token comments describe a light-first console; this conflicts with the product direction agreed for the management console and needs an intentional, component-aware migration rather than a blind global inversion.

The current hotspot portal component contains real journey state for voucher connection, package selection, payment, provisioning and connected state. These behaviours are contractually in scope and must survive visual replacement.

**Open PR #218 is still draft and blocked.** Its own description identifies a critical architecture mismatch: local RouterOS credentials are stored by the Windows connector using DPAPI, but `router_local` subscriber provisioning still enters the cloud-side `resolveRouter()` flow and expects credentials in the database. Do not merge PR #218 or represent private-LAN subscriber provisioning as complete until the connector write protocol, worker routing, tests and physical MikroTik acceptance are complete.

The billing worker imports the existing RADIUS synchronisation path. Therefore connector-backed account reconciliation must cover the entire subscription lifecycle, not only first creation.

## 3. Target experience architecture

### A. Operator workspace

A persistent, light-first service-desk shell for office staff, reception and technicians. Staff may not know network terms, so the interface uses everyday task names and plain status words.

- **Home:** quick actions (Add subscriber, Book installation, Take a payment, Open a ticket, Check routers), at-a-glance live counts, a plain needs-attention list, router status and recent activity. Metrics render only from tenant-scoped live queries; absent data is shown as an honest empty state.
- **Customers:** customer identity, contacts, account history and support context.
- **Subscribers:** service identity, account status, plan, site and a clear "Add subscriber" flow that can hand the installation to a technician.
- **Installations:** field work orders for installations and repairs, assigned to a technician and linked to the subscriber and site.
- **Tickets & Messages:** customer problems and conversations, oldest first.
- **Invoices:** customer bills, payments, unpaid balances and collection, without plan-economics or forecasting sections in the main view.
- **Packages:** one authoritative data-package catalogue (price, speed, allowance) used by subscribers and customer purchase journeys.
- **Hotspots & Vouchers:** Wi-Fi page setup, packages customers see and prepaid voucher stock.
- **Network:** routers, sites, IP pools, usage and equipment. Start with plain status ("Working", "Offline", "Not checked") and keep technical detail secondary.
- **Reports:** practical last-30-day totals and spreadsheet downloads for subscribers, payments and unpaid bills. Do not build cohort, churn or retention charts for the office team.
- **Admin:** staff accounts, settings, integrations and the setup guide.

Navigation groups stay open and are labelled Daily work, Money, Network, Reports and Admin. Do not duplicate an entity under unrelated sections, and do not show a screen to a role that cannot open it.

### B. Customer captive hotspot

A mobile-first, light, low-friction experience for a customer who may be on a restricted network:

1. Identify the ISP brand and current access context.
2. Enter an existing voucher or credentials.
3. Browse available packages when package discovery is enabled.
4. Choose a package and enter the minimum purchase details.
5. Pay only when production Daraja configuration is complete and the tenant has explicitly enabled checkout.
6. Show payment-pending, provisioning and connected states distinctly.
7. Provide a recoverable failure path and support contact.

Do not require payment to use a valid existing voucher. Do not show sample package cards or fake preview vouchers as if they were purchasable.

### C. Subscriber self-service

A separate authenticated customer journey for existing subscribers: service status, plan, billing balance/invoices, payment history, usage period, renewal and support. It must not expose operator-only network controls or another tenant's records.

## 4. Connector and network architecture — release blocker

The intended trust boundary remains local-first:

- RouterOS credentials are entered in the Windows Setup Assistant and stored locally using Windows DPAPI.
- The Windows connector initiates outbound authenticated HTTPS communication. Do not require public RouterOS management exposure, inbound port forwarding or cloud storage of RouterOS passwords.
- Cloud operations persist only a subscription reference, desired operation and idempotency metadata. Subscriber secrets must not be persisted in job payloads, logs or audit descriptions.
- At poll time, the service resolves the subscription under tenant scope, decrypts the required credential in memory, and delivers it only through the authenticated connector response. It must never be returned to browser clients or written to logs.
- The connector validates tenant/site/router binding, operation schema, ownership marker and allowed state transition before making RouterOS changes.
- RouterOS writes are idempotent and followed by read-back verification. Record desired state, applied state, attempt, last error and verification timestamp separately.
- Connector operations must cover PPPoE and HotSpot profile/account create, update, disable and remove.
- Subscription create, renewal, plan change, suspension, reactivation, expiry and cancellation must all route through the selected authority (including `router_local`).
- Never silently fall back from local connector authority to cloud-side RouterOS access.

Required validation: protocol tests, worker lifecycle tests, tenant-isolation tests, retry/idempotency tests, credential-redaction tests, and a physical lab MikroTik test proving that a real subscriber authenticates and receives the intended service profile and speed.

## 5. Usage and fair-use correctness

Usage is only meaningful when its source and freshness are visible. Store and expose source observation time, ingestion time, interval, counter identity and whether a sample is partial. Handle counter resets and router reboots without inventing traffic.

Billing-period aggregation must use the subscription's actual billing boundaries and timezone policy, not calendar-month assumptions. Polling gaps must be visible; never interpolate missing usage and present it as measured.

Fair-use enforcement must be a policy evaluation followed by a safe, auditable router action. Define threshold, grace/hold behaviour, target queue/profile, desired state, applied state, rollback and recheck. A stale or ambiguous usage sample must not trigger a punitive throttle. A throttle must never affect a different subscriber because a username or router mapping is ambiguous.

## 6. Visual system and interaction principles

### Operator console
- Light-first service-desk look: cool white page, white rounded cards, navy ink and one clear internet-service blue for actions. Dark mode is deep navy with the same accents and contrast.
- Signal green, amber and red are reserved for status. Status is communicated with a word and a dot as well as colour.
- Typography and spacing keep labels readable at arm's length for non-technical staff. Use short headings and one short line of help at most; never write paragraphs of explanation inside the console.
- The top bar carries the Tenvik mark, workspace switcher, search, "Add subscriber" and theme control. The sidebar is flat, with every permitted task visible and no collapsed groups.
- Data tables support scan and filtering without hiding important status. Cards and stat tiles link to the screen that acts on the number.
- Charts are not part of the office Home or Reports pages. Use plain totals, short lists and practical tables instead of cohorts, churn, arrows or decorative graphs.
- Mobile layouts prioritise urgent tasks and readable detail; do not merely squeeze desktop tables.

### Customer channels
- Light, calm, ISP-owned branding.
- Clear primary action and large touch targets.
- Short copy, low cognitive load and robust states for weak connectivity.
- Customer portal theming must remain isolated from operator theme preferences.

### Shared foundations
Define tokens for colour, typography, spacing, radius, elevation, focus, motion and responsive breakpoints. Build primitives for page headers, navigation, data tables, status labels, empty states, confirmation, form errors, timelines and loading. Avoid a second parallel component system.

Accessibility target: WCAG 2.2 AA for contrast, keyboard operation, focus visibility, labels, errors and touch targets.

## 7. Data and API boundaries

- Every server read and mutation is tenant-scoped and permission-checked at the server boundary.
- UI components consume typed view models, not direct unvalidated database shapes.
- Mutations use server-side validation, explicit state transitions and idempotency where retries are possible.
- A UI state must correspond to a persisted or verifiable backend state. Optimistic UI is allowed only when rollback and failure reporting are implemented.
- Empty, loading, stale, partial, permission-denied and error states are first-class.
- Never place secrets in client props, URLs, analytics, telemetry or error text.

## 8. Execution sequence

### Phase 0 — Baseline and safety
- Confirm the latest `main` SHA and current open PRs.
- Inventory routes, layouts, navigation, data loaders, actions, API handlers and tests.
- Map each screen to its current backend source and permission boundary.
- Record known broken/incomplete flows and current CI state.
- Keep PR #218 isolated until its connector blocker is resolved.

### Phase 1 — Visual concept approval
- Produce three materially different operator-console directions.
- Compare hierarchy, navigation, density, table treatment, network visualisation and responsive behaviour.
- Produce corresponding light customer portal concepts.
- Select one direction before replacing production screens.

### Phase 2 — Foundations and shell
- Introduce approved design tokens and shared primitives.
- Implement responsive operator shell and navigation.
- Preserve routes, permissions and data contracts while migrating one vertical slice at a time.

### Phase 3 — Core operator workflows
- Migrate command centre, network, subscribers, subscriptions, plans and billing.
- Validate each screen against real query/action contracts.
- Remove obsolete duplicated UI only after route and usage checks.

### Phase 4 — Customer experiences
- Rebuild hotspot studio, captive portal and subscriber self-service on shared brand foundations.
- Preserve voucher, payment gating, provisioning and support journeys.
- Test mobile, slow connection and router redirect behaviour.

### Phase 5 — Operational integrity
- Complete connector-backed local subscriber provisioning and lifecycle operations.
- Correct usage sampling and billing-period accounting.
- Complete safe fair-use enforcement with rollback and physical router acceptance.

### Phase 6 — Release readiness
- Run typecheck, lint, unit/regression, tenant isolation, database checks, mobile and desktop verification, and relevant end-to-end workflows.
- Review screenshots at desktop, tablet and mobile breakpoints.
- Verify Android and desktop artifacts separately; publish only after explicit release approval.
- Update README, release notes, setup guidance and version metadata together.

## 9. Acceptance gates

A phase is not complete because its UI renders. Each change must demonstrate:

1. Correct tenant isolation and permission enforcement.
2. No fabricated/demo data or hard-coded successful state.
3. Existing business behaviour preserved or explicitly migrated.
4. Loading, empty, stale, validation and failure states handled.
5. Keyboard and responsive behaviour checked.
6. Automated checks pass, with failures disclosed rather than hidden.
7. No unverified claims about physical router behaviour.
8. PR review and merge only when its specific acceptance criteria are met.

## 10. Immediate next work

1. Complete the three visual concepts in the private design workspace and inspect their rendered previews.
2. Audit the main-branch route tree, shell, navigation and data contracts beyond the hotspot slice.
3. Turn the connector blocker into a separate, testable implementation workstream.
4. Start production UI changes only after the visual direction is selected; do not make broad token or shell changes as a speculative first patch.
