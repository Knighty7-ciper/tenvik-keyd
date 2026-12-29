/**
 * The settings API.
 *
 * One route for every section, because a section is a document and the
 * document's shape is what changed — not the endpoint.
 *
 * The write path is the important half. Until now `app/api/settings/mpesa`
 * was the ONLY settings endpoint, so the FreeRADIUS server IP that the
 * settings page displayed could not be saved from anywhere. A control that
 * shows a value and cannot change it is worse than no control, because it
 * tells the operator the setting is managed when it is not.
 *
 * WHAT THIS ROUTE WILL NOT DO
 *
 * It will not accept a secret and return it. The M-Pesa consumer secret
 * and the passkey are write-only: the operator types them, they are
 * encrypted, and the response says whether one is configured and whether
 * it is still in the clear. Never the value.
 */

import { json } from "@/lib/http";
import { apiPermission, apiStaff } from "@/lib/auth";
import { limit, BUDGETS } from "@/lib/rate-limit";
import {
  readAllSettings,
  readSettings,
  saveSettings,
  defaultFor,
  type SettingsSection,
} from "@/lib/settings";
import { audit, auditContext } from "@/lib/audit";
import { MAX_LOGO_LENGTH, safeLogoUrl } from "@/lib/branding";

export const dynamic = "force-dynamic";

const SECTIONS: SettingsSection[] = [
  "trial",
  "dunning",
  "branding",
  "tax",
  "security",
  "notifications",
  "portal",
  "hotspot",
  "plan_defaults",
  "fair_use",
];

function isSection(value: unknown): value is SettingsSection {
  return (
    typeof value === "string" &&
    (SECTIONS as string[]).includes(value)
  );
}

/**
 * Read the settings.
 *
 * `?section=trial` reads one; without it, all of them come back, which is
 * what the settings page needs.
 */
export async function GET(request: Request) {
  const session = await apiStaff();
  if (!session) {
    return json({ error: "unauthorised" }, { status: 401 });
  }

  const limited = await limit(request, BUDGETS.general, {
    tenantId: session.tenantId,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const section = url.searchParams.get("section");

  if (section) {
    if (!isSection(section)) {
      return json(
        {
          error: "unknown_section",
          message: `"${section}" is not a settings section`,
          sections: SECTIONS,
        },
        { status: 400 },
      );
    }

    return json({
      section,
      values: await readSettings(session.tenantId, section),
    });
  }

  return json({
    sections: SECTIONS,
    values: await readAllSettings(session.tenantId),
    defaults: Object.fromEntries(
      SECTIONS.map((name) => [name, defaultFor(name)]),
    ),
  });
}

/**
 * Write a settings section.
 *
 * The body is `{ section, values }`. The values are merged over what is
 * already stored, so a client that sends only the fields it knows about
 * does not wipe the fields it does not.
 */
export async function POST(request: Request) {
  const session = await apiStaff();
  if (!session) {
    return json({ error: "unauthorised" }, { status: 401 });
  }

  // Changing settings is an administrative action. The permission check
  // is the same one the settings page uses, so a technician with console
  // access cannot change the tax rate.
  const permitted = await apiPermission("manageSettings");
  if (!permitted.ok) {
    return json({ error: permitted.error }, { status: permitted.status });
  }

  const limited = await limit(request, BUDGETS.general, {
    tenantId: session.tenantId,
  });
  if (limited) return limited;

  let body: { section?: unknown; values?: unknown };
  try {
    body = (await request.json()) as { section?: unknown; values?: unknown };
  } catch {
    return json(
      { error: "invalid_body", message: "The body must be JSON" },
      { status: 400 },
    );
  }

  if (!isSection(body.section)) {
    return json(
      {
        error: "unknown_section",
        message: "A valid section is required",
        sections: SECTIONS,
      },
      { status: 400 },
    );
  }

  if (
    !body.values ||
    typeof body.values !== "object" ||
    Array.isArray(body.values)
  ) {
    return json(
      {
        error: "invalid_values",
        message: "The values must be an object",
      },
      { status: 400 },
    );
  }

  let values = body.values as Record<string, unknown>;
  if (body.section === "branding") {
    const limits: Record<string, number> = {
      companyName: 80,
      tagline: 140,
      footer: 240,
      supportEmail: 160,
      supportPhone: 40,
      address: 200,
      kraPin: 20,
      invoicePrefix: 12,
    };
    const clean: Record<string, unknown> = {};
    for (const [key, limit] of Object.entries(limits)) {
      if (values[key] === undefined) continue;
      if (typeof values[key] !== "string") {
        return json({ error: `${key} must be text.` }, { status: 400 });
      }
      const text = String(values[key]).trim();
      if (text.length > limit) {
        return json({ error: `${key} is too long. Keep it under ${limit} characters.` }, { status: 400 });
      }
      clean[key] = text;
    }
    if (typeof clean.supportEmail === "string" && clean.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.supportEmail)) {
      return json({ error: "Enter a valid support email address." }, { status: 400 });
    }
    if (values.logoUrl !== undefined) {
      if (values.logoUrl === null || values.logoUrl === "") {
        clean.logoUrl = "";
      } else {
        if (typeof values.logoUrl !== "string" || values.logoUrl.length > MAX_LOGO_LENGTH) {
          return json({ error: "The logo is too large. Use an image under 200 KB." }, { status: 400 });
        }
        const logoUrl = safeLogoUrl(values.logoUrl);
        if (!logoUrl) {
          return json({ error: "The logo must be a valid image or https address." }, { status: 400 });
        }
        clean.logoUrl = logoUrl;
      }
    }
    values = clean;
  }
  if (body.section === "fair_use") {
    const access = values.access;
    const action = values.action;
    const throttleKbps = values.throttleKbps;
    if (typeof values.enabled !== "boolean") {
      return json({ error: "Fair-use enabled must be a boolean." }, { status: 400 });
    }
    if (!["both", "hotspot", "pppoe", "none"].includes(String(access))) {
      return json({ error: "Choose a valid fair-use access scope." }, { status: 400 });
    }
    if (!["throttle", "monitor_only"].includes(String(action))) {
      return json({ error: "Choose a supported fair-use action." }, { status: 400 });
    }
    if (throttleKbps !== null && throttleKbps !== undefined &&
        (!Number.isInteger(throttleKbps) || Number(throttleKbps) <= 0)) {
      return json({ error: "A custom throttle speed must be a positive whole number of kbps." }, { status: 400 });
    }
    values.configured = true;
  }

  const before = await readSettings(session.tenantId, body.section);
  const saved = await saveSettings(
    session.tenantId,
    body.section,
    values,
  );

  // A settings change is exactly the kind of thing the audit log exists
  // for. "Who changed the tax rate" has to have an answer.
  await audit(
    auditContext(session, request),
    "settings.updated",
    "settings",
    body.section,
    { before, after: saved },
  );

  return json({
    section: body.section,
    values: saved,
  });
}
