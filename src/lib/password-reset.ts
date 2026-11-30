const USER_ID_PATTERN = /^[A-Z0-9][A-Z0-9._/-]{1,49}$/;

export function normalizePasswordResetUserId(value: unknown): string | null {
  const userId = String(value ?? "").trim().toUpperCase();
  return USER_ID_PATTERN.test(userId) ? userId : null;
}

export function isGuestUserId(value: unknown): boolean {
  const userId = String(value ?? "").trim().toUpperCase();
  return userId.startsWith("GUEST");
}

// Roll numbers: "21-DCH-008", "25-BBA-FR-003", "25-PGDHRM-17", "24DZO003". Staff IDs start with letters.
const STUDENT_ID_PATTERN = /^\d{2}-?[A-Z]{2,6}-?(?:[A-Z]{2}-?)?\d{2,3}$/;

export function isStudentUserId(value: unknown): boolean {
  return STUDENT_ID_PATTERN.test(String(value ?? "").trim().toUpperCase());
}

/** General accounts sign in with a 10-digit mobile number as their user ID. */
export function isGeneralUserId(value: unknown): boolean {
  return /^\d{10}$/.test(String(value ?? "").trim());
}

export function normalizePasswordResetOtp(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 6);
}

export function validateResetPassword(
  password: unknown,
  confirmation: unknown,
): string | null {
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    return "Password must be between 6 and 128 characters";
  }
  if (password !== confirmation) return "Passwords do not match";
  return null;
}
