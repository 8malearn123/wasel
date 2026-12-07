import { addDays, type IsoDate, type StatusTone } from '@/design';

/**
 * A made-up sales ledger for the gallery: the same 2,000 invoices on every
 * visit (a seeded generator), dated over the last 90 days so «اليوم» and
 * «هذا الأسبوع» always find some. Names are demo names.
 */

export type SaleStatus = 'paid' | 'partially_returned' | 'returned';
export type SaleMethod = 'cash' | 'mada' | 'split';

export interface Sale {
  id: string;
  number: number;
  customer: string;
  phone: string;
  device: string;
  imei: string | null;
  /** Halalas. */
  total: number;
  method: SaleMethod;
  status: SaleStatus;
  /** The business day, YYYY-MM-DD. */
  day: IsoDate;
}

export const saleStatuses: Record<SaleStatus, { label: string; tone: StatusTone }> = {
  paid: { label: 'مدفوعة', tone: 'ok' },
  partially_returned: { label: 'مسترجعة جزئيًا', tone: 'wait' },
  returned: { label: 'مسترجعة', tone: 'bad' },
};

export const saleMethods: Record<SaleMethod, string> = { cash: 'نقد', mada: 'مدى', split: 'مقسّمة' };

const firstNames = ['عبدالله', 'محمد', 'فهد', 'سارة', 'نورة', 'خالد', 'ريم', 'أحمد', 'ليان', 'سلطان', 'منيرة', 'تركي', 'هيا', 'ماجد', 'جود', 'إبراهيم'];
const familyNames = ['القحطاني', 'الشمري', 'العتيبي', 'الدوسري', 'الحربي', 'الغامدي', 'الزهراني', 'المطيري', 'السبيعي', 'العنزي', 'الشهري', 'البقمي'];
const devices: readonly { name: string; imei: boolean; from: number; to: number }[] = [
  { name: 'iPhone 17 Pro Max 256GB', imei: true, from: 5349, to: 5899 },
  { name: 'iPhone 17 128GB', imei: true, from: 3399, to: 3699 },
  { name: 'iPhone 15 Pro مستعمل', imei: true, from: 2199, to: 2899 },
  { name: 'Galaxy S26 Ultra', imei: true, from: 4999, to: 5499 },
  { name: 'Galaxy A56', imei: true, from: 1299, to: 1499 },
  { name: 'Pixel 10 Pro', imei: true, from: 3899, to: 4299 },
  { name: 'AirPods Pro 3', imei: false, from: 949, to: 999 },
  { name: 'لزقة شاشة زجاج', imei: false, from: 49, to: 79 },
  { name: 'شاحن 25W', imei: false, from: 89, to: 129 },
  { name: 'كفر MagSafe', imei: false, from: 149, to: 199 },
];
const tacs = ['35209312', '35491827', '35686800', '35332611', '35099218'];

/** mulberry32: small, fast and the same everywhere. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A 15-digit IMEI whose last digit is its Luhn check digit. */
export function withCheckDigit(fourteen: string): string {
  let sum = 0;
  for (let index = 0; index < 14; index += 1) {
    let digit = Number(fourteen[index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return `${fourteen}${(10 - (sum % 10)) % 10}`;
}

/** `count` sales over the 90 days up to `today` (the shop's, useShopToday()), the same ones for the same seed. */
export function makeLedger(count: number, today: IsoDate, seed = 2026): Sale[] {
  const random = seeded(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const sales: Sale[] = [];
  for (let index = 0; index < count; index += 1) {
    const device = pick(devices);
    const riyals = device.from + Math.floor(random() * (device.to - device.from + 1));
    const halalas = random() < 0.2 ? Math.floor(random() * 100) : 0;
    const roll = random();
    const status: SaleStatus = roll < 0.82 ? 'paid' : roll < 0.94 ? 'partially_returned' : 'returned';
    const methodRoll = random();
    const method: SaleMethod = methodRoll < 0.35 ? 'cash' : methodRoll < 0.9 ? 'mada' : 'split';
    const serial = String(Math.floor(random() * 1_000_000)).padStart(6, '0');
    const number = 1000 + count - index;
    sales.push({
      id: `sale-${number}`,
      number,
      customer: `${pick(firstNames)} ${pick(familyNames)}`,
      phone: `05${String(Math.floor(random() * 100_000_000)).padStart(8, '0')}`,
      device: device.name,
      imei: device.imei ? withCheckDigit(`${pick(tacs)}${serial}`) : null,
      total: riyals * 100 + halalas,
      method,
      status,
      // Newest first by number; about 22 a day over 90 days.
      day: addDays(today, -Math.floor((index / count) * 90)),
    });
  }
  return sales;
}
