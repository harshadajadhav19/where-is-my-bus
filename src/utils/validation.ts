export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_REGEX = /^\d{10}$/;

export const MAX_PHOTO_SIZE_MB = 2;
export const MAX_PHOTO_SIZE_BYTES = MAX_PHOTO_SIZE_MB * 1024 * 1024;

export const MAX_RECEIPT_SIZE_MB = 2;
export const MAX_RECEIPT_SIZE_BYTES = MAX_RECEIPT_SIZE_MB * 1024 * 1024;

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(String(email || '').trim());
}

export function isValidPhone(phone: string): boolean {
  return PHONE_REGEX.test(String(phone || '').trim());
}

export function validateLoginIdentifier(identifier: string): string | null {
  const cleaned = String(identifier || '').trim();
  if (!cleaned) {
    return 'Please enter your registered email address or 10-digit mobile number.';
  }
  const isNumericOnly = /^\d+$/.test(cleaned);
  if (isNumericOnly) {
    if (!isValidPhone(cleaned)) {
      return 'Mobile number must be exactly 10 digits.';
    }
    return null;
  }
  if (!isValidEmail(cleaned)) {
    return 'Please enter a valid email address (e.g. name@sgi.edu.in) or a 10-digit mobile number.';
  }
  return null;
}

export function formatFileSizeMb(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0.00 MB';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateSingleDropPoint(rawDropPoint: string): { valid: boolean; value: string; error?: string } {
  const trimmed = String(rawDropPoint || '').trim();
  if (!trimmed || trimmed.length < 2) {
    return {
      valid: false,
      value: '',
      error: 'A primary drop point is required for the route.'
    };
  }
  if (/[,;\n|]/.test(trimmed)) {
    return {
      valid: false,
      value: '',
      error: 'Only one primary drop point is allowed per route (do not separate multiple drop points with commas, semicolons, or new lines).'
    };
  }
  return { valid: true, value: trimmed };
}
