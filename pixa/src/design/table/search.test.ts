import { describe, expect, it } from 'vitest';
import { normalizeForSearch, normalizeQuery } from './search';

const TATWEEL = String.fromCharCode(0x0640);
const FATHA = String.fromCharCode(0x064e);
const SHADDA = String.fromCharCode(0x0651);
const ARABIC_FIVE = String.fromCharCode(0x0665);

describe('normalizeForSearch', () => {
  it('reads every alef with a hamza or madda as a plain alef', () => {
    expect(normalizeForSearch('أحمد')).toBe(normalizeForSearch('احمد'));
    expect(normalizeForSearch('إبراهيم')).toBe('ابراهيم');
    expect(normalizeForSearch('آمنة')).toBe('امنه');
  });

  it('reads ى as ي and ة as ه', () => {
    expect(normalizeForSearch('مصطفى')).toBe('مصطفي');
    expect(normalizeForSearch('مكة')).toBe(normalizeForSearch('مكه'));
  });

  it('drops diacritics and the tatweel', () => {
    expect(normalizeForSearch(`مُحَ${SHADDA}مَد`)).toBe('محمد');
    expect(normalizeForSearch(`فـ${TATWEEL}هد`)).toBe('فهد');
    expect(normalizeForSearch(`سَ${FATHA}ارة`)).toBe('ساره');
  });

  it('reads Arabic-Indic digits as Latin ones', () => {
    expect(normalizeForSearch(`05${ARABIC_FIVE}`)).toBe('055');
  });

  it('ignores case and extra spaces', () => {
    expect(normalizeForSearch('  iPhone   17  PRO ')).toBe('iphone 17 pro');
  });
});

describe('normalizeQuery', () => {
  it('searches a number read off a box without its spaces and dashes', () => {
    expect(normalizeQuery('35 209312 418225 3')).toBe('352093124182253');
    expect(normalizeQuery('05-5512-3471')).toBe('0555123471');
  });

  it('keeps the spaces of words', () => {
    expect(normalizeQuery('عبدالله القحطاني')).toBe('عبدالله القحطاني');
  });
});
