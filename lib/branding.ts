/**
 * Workspace branding helpers.
 *
 * The console shows the operator's own business name and logo. A workspace
 * that has not set them falls back to the workspace name and a plain initial
 * mark, never the Tenvik product mark.
 */

export interface ConsoleBrand {
  name: string;
  logoUrl: string | null;
  tagline: string;
}

export interface BrandingSettings {
  companyName?: string;
  tagline?: string;
  logoUrl?: string;
  footer?: string;
  supportEmail?: string;
  supportPhone?: string;
  address?: string;
  kraPin?: string;
}

const LOGO_DATA_URL =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

/** The largest logo accepted by the settings form and API. */
export const MAX_LOGO_LENGTH = 300_000;

/**
 * Accept only an http(s) address or a small embedded image. Anything else is
 * rejected so a settings value can never become a script URL.
 */
export function safeLogoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_LENGTH) return null;

  if (LOGO_DATA_URL.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function consoleBrandFrom(
  tenantName: string,
  branding: BrandingSettings | null | undefined,
): ConsoleBrand {
  const name = branding?.companyName?.trim() || tenantName.trim() || "Workspace";
  const tagline = branding?.tagline?.trim() || "";
  const logoUrl = safeLogoUrl(branding?.logoUrl);
  return { name, logoUrl, tagline };
}

export function brandInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "W";
}
