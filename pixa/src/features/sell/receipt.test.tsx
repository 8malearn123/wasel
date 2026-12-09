import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createFormat, createTranslator } from '@/i18n';
import { ar } from '@/i18n/catalogs/ar';
import { en } from '@/i18n/catalogs/en';
import { bare, renderWithDesign } from '@/test/render';
import type { PricedLine, ReceiptSettings, SaleDocument, Totals } from './api';
import { Receipt, type Paper } from './receipt';
import type { ReceiptWords } from './receipt-words';

const arabicOnly: ReceiptWords = { ar: createTranslator('ar', ar), en: null, format: createFormat('ar', ar) };
const bilingual: ReceiptWords = { ...arabicOnly, en: createTranslator('en', en) };

function line(no: number, description: string, qty: number, unitPrice: number, vatRate: number, discount = 0): PricedLine {
  const gross = unitPrice * qty;
  const amount = gross - discount;
  // The database's numbers, written out for the test: VAT inside the price (15/115).
  const vat = vatRate === 0 ? 0 : Math.round((amount * vatRate) / (10_000 + vatRate));
  return {
    line_no: no,
    variant_id: `v${no}`,
    unit_id: null,
    description,
    qty,
    unit_price: unitPrice,
    gross,
    line_discount: discount,
    doc_discount: 0,
    discount,
    amount,
    net: amount - vat,
    vat,
    total: amount,
    vat_rate_bp: vatRate,
    tax_category: vatRate === 0 ? 'O' : 'S',
  };
}

function totals(lines: PricedLine[]): Totals {
  const sum = (pick: (l: PricedLine) => number) => lines.reduce((total, l) => total + pick(l), 0);
  const amountDue = sum((l) => l.total);
  return {
    gross: sum((l) => l.gross),
    discount_total: sum((l) => l.discount),
    net_total: sum((l) => l.net),
    vat_lines_total: sum((l) => l.vat),
    vat_total: sum((l) => l.vat),
    vat_adjustment: 0,
    total_with_vat: amountDue,
    payable_rounding: 0,
    prepaid_amount: 0,
    amount_due: amountDue,
  };
}

function sale({ registered }: { registered: boolean }): SaleDocument {
  const rate = registered ? 1500 : 0;
  const lines = [line(1, 'iPhone 15 · 128GB · أسود · 356789012345678', 1, 349_900, rate), line(2, 'شاحن Anker 30W', 2, 8_900, rate, 1_000)];
  const all = totals(lines);
  return {
    document: {
      id: 'd1',
      type_code: 388,
      subtype: 'simplified',
      document_no: 'INV-B01-000042',
      issued_at: '2026-12-07T09:30:00Z',
      totals: all,
      zatca_status: registered ? 'simulated' : 'not_applicable',
      printable: true,
    },
    lines,
    payments: [
      { tender: 'card', direction: 'in', amount: 300_000, reference: null, card_network: 'mada', tendered: null, change: null },
      { tender: 'cash', direction: 'in', amount: all.amount_due - 300_000, reference: null, card_network: null, tendered: 70_000, change: 70_000 - (all.amount_due - 300_000) },
    ],
    seller: {
      name: 'شركة النخبة للاتصالات',
      trade_name: 'النخبة للجوالات',
      vat_number: registered ? '300000000000003' : null,
      cr_number: '1010000000',
      phone: '0500000000',
      address: { building_no: '1234', street: 'طريق العليا', district: 'العليا', city: 'الرياض', postal_code: '12211' },
      branch: { id: 'b1', code: 'B01', name: 'فرع العليا' },
    },
    // A QR code's TLV in base64 (tags 1 and 2 are enough to draw one).
    zatca: { status: registered ? 'simulated' : 'not_applicable', qr_tlv: registered ? 'AQVQSVhBAg8zMDAwMDAwMDAwMDAwMDM=' : null, attempts: registered ? 1 : 0 },
    sale: { id: 's1', channel: 'pos', register_name: 'الدرج 1', shift_no: 'S-0007', cashier: 'فهد' },
  };
}

const settings: ReceiptSettings = {
  paper: '80mm',
  language: 'ar',
  footer: 'الاستبدال خلال 7 أيام بالفاتورة',
  show_logo: false,
  shop: { trade_name: 'النخبة للجوالات', legal_name: null, vat_number: null, cr_number: null, phone: null, address: null, logo_url: null },
  branch: null,
};

function renderReceipt(doc: SaleDocument, paper: Paper = 'roll', words: ReceiptWords = arabicOnly) {
  renderWithDesign(<Receipt doc={doc} settings={settings} paper={paper} words={words} />);
  return screen.getByRole('article');
}

describe('Receipt', () => {
  it('is a simplified tax invoice in a shop registered for VAT: its VAT number, the VAT, and the QR code', () => {
    const receipt = renderReceipt(sale({ registered: true }));
    expect(within(receipt).getByText('فاتورة ضريبية مبسطة')).toBeDefined();
    expect(receipt.querySelector('[data-slot="vat-number"]')?.textContent).toContain('300000000000003');
    expect(within(receipt).getByText(bare('ضريبة القيمة المضافة 15%'))).toBeDefined();
    expect(within(receipt).getByText('الإجمالي قبل الضريبة')).toBeDefined();
    // Drawn once its chunk is here; its place is held until then, named the same.
    expect(within(receipt).getByRole('img', { name: 'رمز التحقق من الفاتورة' })).toBeDefined();
  });

  it('is a plain invoice in a shop that is not: no VAT number, no VAT, no QR code', () => {
    const receipt = renderReceipt(sale({ registered: false }));
    expect(within(receipt).getByText('فاتورة')).toBeDefined();
    expect(within(receipt).queryByText('فاتورة ضريبية مبسطة')).toBeNull();
    expect(receipt.querySelector('[data-slot="vat-number"]')).toBeNull();
    expect(within(receipt).queryByText(/ضريبة القيمة المضافة/)).toBeNull();
    expect(within(receipt).queryByText('الإجمالي قبل الضريبة')).toBeNull();
    expect(within(receipt).queryByRole('img', { name: 'رمز التحقق من الفاتورة' })).toBeNull();
  });

  it('says who sold, where and when, every line, and how it was paid, with the change', () => {
    const doc = sale({ registered: true });
    const receipt = renderReceipt(doc);
    for (const text of ['النخبة للجوالات', 'شركة النخبة للاتصالات', 'فرع العليا', '1234 طريق العليا · العليا · الرياض 12211', 'INV-B01-000042', 'فهد', 'الدرج 1']) {
      expect(within(receipt).getByText(text)).toBeDefined();
    }
    expect(receipt.querySelectorAll('[data-slot="receipt-line"]')).toHaveLength(2);
    expect(within(receipt).getByText('شاحن Anker 30W')).toBeDefined();
    expect(within(receipt).getByText('بطاقة · مدى')).toBeDefined();
    expect(within(receipt).getByText('المستلم')).toBeDefined();
    expect(within(receipt).getByText('الباقي')).toBeDefined();
    expect(within(receipt).getByText('الاستبدال خلال 7 أيام بالفاتورة')).toBeDefined();
    expect(receipt.querySelector('[data-slot="receipt-total"]')?.textContent).toContain('3,667.00');
    // A screen reader reads each list as its pairs: each row of a <dl> a <div> holding one term and its value.
    for (const list of receipt.querySelectorAll('dl')) {
      for (const row of list.children) {
        expect([row.tagName, ...[...row.children].map((child) => child.tagName)]).toEqual(['DIV', 'DT', 'DD']);
      }
    }
  });

  it('on a roll, puts the quantity and price under the item; on A4, in columns of their own', () => {
    const doc = sale({ registered: true });
    const roll = renderReceipt(doc, 'roll');
    expect(roll.getAttribute('data-receipt')).toBe('roll');
    expect(within(roll).queryByRole('columnheader', { name: 'الكمية' })).toBeNull();
    expect(within(roll).getByText('2 ×')).toBeDefined();
  });

  it('on A4, has the quantity and price columns', () => {
    const a4 = renderReceipt(sale({ registered: true }), 'a4');
    expect(a4.getAttribute('data-receipt')).toBe('a4');
    expect(within(a4).getByRole('columnheader', { name: 'الكمية' })).toBeDefined();
    expect(within(a4).getByRole('columnheader', { name: 'السعر' })).toBeDefined();
  });

  it('prints in English after the Arabic when the shop prints both, whatever the screen’s language', () => {
    const receipt = renderReceipt(sale({ registered: true }), 'roll', bilingual);
    const title = receipt.querySelector('[data-slot="receipt-title"]');
    expect(title?.textContent).toBe('فاتورة ضريبية مبسطة Simplified Tax Invoice');
    expect(within(receipt).getByText(bare('VAT 15%'))).toBeDefined();
    expect(receipt.getAttribute('dir')).toBe('rtl');
  });

  it('stays dark on light in either theme: it is paper', () => {
    const receipt = renderReceipt(sale({ registered: false }));
    expect(receipt.hasAttribute('data-paper')).toBe(true);
  });
});
