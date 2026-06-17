export const KIOSK_ALLOWED_EMAIL = (
  import.meta.env.VITE_KIOSK_ALLOWED_EMAIL || ""
)
  .trim()
  .toLowerCase();

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function isInternalRole(role) {
  return role === "admin" || role === "staff";
}

export function isAllowedKioskEmail(email) {
  return Boolean(KIOSK_ALLOWED_EMAIL && normalizeEmail(email) === KIOSK_ALLOWED_EMAIL);
}
