/** Returns an Indian mobile number as +91XXXXXXXXXX, or null if it is not one. */
export function normalizePhone(input: string): string | null {
  if (!/^\+?[\d\s-]+$/.test(input.trim())) return null;
  let digits = input.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}
