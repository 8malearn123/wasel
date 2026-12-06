/**
 * IMEI display. An IMEI is 15 digits: 8 for the model (TAC), 6 for the serial
 * and 1 check digit. PIXA shows it in the groups printed on boxes and in
 * device settings, «35 209312 418225 3», so it can be read out and compared
 * group by group. A 16-digit IMEISV ends in a 2-digit software version.
 */

/** The digits only, as stored and as copied. */
export function imeiDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

const groups: Record<number, readonly number[]> = {
  15: [2, 6, 6, 1],
  16: [2, 6, 6, 2],
};

/** «352093124182253» → «35 209312 418225 3». Any other length comes back as plain digits. */
export function formatImei(raw: string): string {
  const digits = imeiDigits(raw);
  const sizes = groups[digits.length];
  if (!sizes) return digits;
  const parts: string[] = [];
  let start = 0;
  for (const size of sizes) {
    parts.push(digits.slice(start, start + size));
    start += size;
  }
  return parts.join(' ');
}

/** True when the 15-digit IMEI's last digit is its Luhn check digit. */
export function isValidImei(raw: string): boolean {
  const digits = imeiDigits(raw);
  if (digits.length !== 15) return false;
  let sum = 0;
  for (let index = 0; index < 15; index += 1) {
    let digit = Number(digits[index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}
