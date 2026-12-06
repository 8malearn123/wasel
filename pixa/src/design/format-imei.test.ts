import { describe, expect, it } from 'vitest';
import { formatImei, imeiDigits, isValidImei } from './format-imei';

describe('formatImei', () => {
  it('groups a 15-digit IMEI as printed on the box', () => {
    expect(formatImei('352093124182253')).toBe('35 209312 418225 3');
  });

  it('groups a 16-digit IMEISV with its two-digit software version', () => {
    expect(formatImei('3520931241822501')).toBe('35 209312 418225 01');
  });

  it('accepts spaces and dashes in what was typed or scanned', () => {
    expect(formatImei('35-209312-418225-3')).toBe('35 209312 418225 3');
    expect(formatImei(' 35 209312 418225 3 ')).toBe('35 209312 418225 3');
  });

  it('leaves any other length as plain digits', () => {
    expect(formatImei('12345')).toBe('12345');
  });
});

describe('imeiDigits', () => {
  it('keeps the digits only, as stored and copied', () => {
    expect(imeiDigits('35 209312 418225 3')).toBe('352093124182253');
  });
});

describe('isValidImei', () => {
  it('accepts an IMEI whose last digit is its Luhn check digit', () => {
    expect(isValidImei('352093124182253')).toBe(true);
    expect(isValidImei('490154203237518')).toBe(true);
  });

  it('refuses a wrong check digit, or a wrong length', () => {
    expect(isValidImei('352093124182254')).toBe(false);
    expect(isValidImei('35209312418225')).toBe(false);
    expect(isValidImei('3520931241822501')).toBe(false);
  });
});
