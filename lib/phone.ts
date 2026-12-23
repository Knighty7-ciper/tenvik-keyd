/**
 * Phone number normalisation.
 *
 * Kenyan numbers are written many ways: 0712345001, +254712345001,
 * 254712345001. They are all the same handset, and a comparison that treats
 * them as different is a comparison that will eventually let the wrong
 * customer match.
 *
 * This lives on its own rather than inside a feature module because two
 * unrelated features need it: the portal PIN flow identifies a customer by
 * phone, and the C2B payment callback identifies one by phone.
 */

/**
 * Reduce a phone number to its canonical form: country code, then the
 * national digits, with no separators.
 */
export function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");

  if (digits.startsWith("254")) return digits;
  if (digits.startsWith("0") && digits.length >= 9) {
    return `254${digits.slice(1)}`;
  }
  if (digits.length === 9) return `254${digits}`;
  return digits;
}

/**
 * Normalise a number in any Kenyan format — 0712…, 254712…, +254 712…,
 * with or without spaces or dashes — to 254XXXXXXXXX. Returns null when the
 * result is not a valid Kenyan mobile number.
 */
export function normaliseKenyanPhone(phone: string): string | null {
  const normalised = normalisePhone(phone);
  return /^254\d{9}$/.test(normalised) ? normalised : null;
}

/** Whether two phone numbers are the same handset. */
export function samePhone(a: string, b: string): boolean {
  return normalisePhone(a) === normalisePhone(b);
}
