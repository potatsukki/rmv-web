import { describe, expect, it } from 'vitest';
import {
  extractGcashReference,
  isValidGcashReference,
  MIN_REFERENCE_CONFIDENCE,
  normalizeGcashReference,
  type OcrLine,
} from './gcash-reference';

const lines = (...texts: string[]): OcrLine[] => texts.map((text) => ({ text }));

describe('normalizeGcashReference / isValidGcashReference', () => {
  it('drops spaces like the server, keeps leading zeros, and keeps the existing 13-digit rule', () => {
    expect(normalizeGcashReference('9046 938 268510')).toBe('9046938268510');
    expect(normalizeGcashReference(' 0012\t345 678901 ')).toBe('0012345678901');
    expect(isValidGcashReference('9046 938 268510')).toBe(true);
    expect(isValidGcashReference('9046938268510')).toBe(true);
    for (const value of ['', '904693826851', '90469382685100', '9046-938-268510', '9O46938268510']) {
      expect(isValidGcashReference(value)).toBe(false);
    }
  });
});

describe('extractGcashReference (OCR text of a GCash receipt)', () => {
  it('reads the spec example "Ref No. 9046 938 268510" as "9046938268510"', () => {
    expect(extractGcashReference(lines('Ref No. 9046 938 268510 Nov 06, 2026 7:37 AM')))
      .toEqual({ status: 'found', reference: '9046938268510' });
  });

  it('takes the labeled number, not the phone number, amount, date or another long number', () => {
    const receipt = lines(
      'Express Send',
      'JU••••N D.',
      '+63 917 555 0123',
      'Sent via GCash',
      'Account 0917 555 012345',
      'Amount 500.00',
      'Total Amount Sent P500.00',
      'Ref No. 1234 567 890123 Nov 06, 2026 7:37 AM',
    );
    expect(extractGcashReference(receipt)).toEqual({ status: 'found', reference: '1234567890123' });
  });

  it.each([
    ['Reference No. 1234 567 890123'],
    ['Reference Number: 1234567890123'],
    ['Ref. No. 1234 567 890123'],
    ['REF NO 1234 567 890123'],
    ['RefNo.1234567890123'],
    ['Ref # 1234 567 890123'],
    ['ref no: 1234 567 890123'],
  ])('understands the label in %j', (text) => {
    expect(extractGcashReference(lines(text))).toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('reads a number printed on the line under its label', () => {
    expect(extractGcashReference(lines('Reference No.', '1234 567 890123', 'Nov 06, 2026')))
      .toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('keeps leading zeros (string, never a number)', () => {
    expect(extractGcashReference(lines('Ref No. 0012 345 678901'))).toEqual({ status: 'found', reference: '0012345678901' });
  });

  it('stops at 13 digits on a group boundary, so a following date is not glued on', () => {
    expect(extractGcashReference(lines('Ref No. 1234 567 890123 06 Nov 2026'))).toEqual({ status: 'found', reference: '1234567890123' });
  });

  // QA 2026-12-01 (LOW): these returned the 13-digit prefix "1234567890123" instead of manual entry.
  it.each([
    ['Ref No. 1234567890123-4'],
    ['Ref No. 1234 567 890123O'],
    ['Ref No. 1234567890123.4'],
    ['Ref No. 1234 567 890123-4'],
    ['Ref No. 1234567890123,5'],
    ['Ref No. 1234 567 8901234'],
    ['Ref No. 1234 567O 890123'],
    ['Ref No. 1234 567 890123l'],
    ['Ref No. 1234 567 890123.'],
  ])('rejects a malformed reference %j instead of taking its first 13 digits', (text) => {
    expect(extractGcashReference(lines(text))).toEqual({ status: 'not_found', reason: 'no_number' });
  });

  it('rejects a malformed reference on the line under its label too', () => {
    expect(extractGcashReference(lines('Reference No.', '1234567890123-4'))).toEqual({ status: 'not_found', reason: 'no_number' });
  });

  it.each([
    ['Ref No. 1234 567 890123 Nov 06, 2026 7:37 AM'],
    ['Ref No. 1234 567 890123 06 Nov 2026'],
    ['Ref No. 1234567890123 Nov 06, 2026 7:37 AM'],
    ['Ref No.\t1234 567 890123\t06 Nov 2026'],
  ])('still reads a reference followed by a separate date: %j', (text) => {
    expect(extractGcashReference(lines(text))).toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('never guesses: a short, long or misread number falls back to manual entry', () => {
    expect(extractGcashReference(lines('Ref No. 1234 567 89012'))).toEqual({ status: 'not_found', reason: 'no_number' });
    expect(extractGcashReference(lines('Ref No. 12345678901234'))).toEqual({ status: 'not_found', reason: 'no_number' });
    expect(extractGcashReference(lines('Ref No. 9O46 938 268510'))).toEqual({ status: 'not_found', reason: 'no_number' });
    expect(extractGcashReference(lines('Ref No.'))).toEqual({ status: 'not_found', reason: 'no_number' });
  });

  it('ignores 13-digit numbers that have no reference label (or only look like one)', () => {
    expect(extractGcashReference(lines('Mobile 0917 555 012345', '1234567890123'))).toEqual({ status: 'not_found', reason: 'no_label' });
    expect(extractGcashReference(lines('Reflect 1234567890123'))).toEqual({ status: 'not_found', reason: 'no_label' });
    expect(extractGcashReference(lines())).toEqual({ status: 'not_found', reason: 'no_label' });
  });

  it('treats two different labeled numbers as ambiguous, but the same number twice as found', () => {
    expect(extractGcashReference(lines('Ref No. 1234 567 890123', 'Reference No. 9999 567 890123')))
      .toEqual({ status: 'not_found', reason: 'ambiguous' });
    expect(extractGcashReference(lines('Ref No. 1234 567 890123', 'Reference No. 1234567890123')))
      .toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('falls back to manual entry when a digit group was read weakly', () => {
    const read = (confidence: number): OcrLine[] => [{
      text: 'Ref No. 1234 567 890123',
      words: [
        { text: 'Ref', confidence: 96 }, { text: 'No.', confidence: 95 },
        { text: '1234', confidence: 94 }, { text: '567', confidence }, { text: '890123', confidence: 93 },
      ],
    }];
    expect(extractGcashReference(read(MIN_REFERENCE_CONFIDENCE - 25))).toEqual({ status: 'not_found', reason: 'low_confidence' });
    expect(extractGcashReference(read(91))).toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('uses the line confidence when the words do not spell the number', () => {
    expect(extractGcashReference([{ text: 'Ref No. 1234 567 890123', confidence: 30, words: [] }]))
      .toEqual({ status: 'not_found', reason: 'low_confidence' });
    expect(extractGcashReference([{ text: 'Ref No. 1234 567 890123', confidence: 88 }]))
      .toEqual({ status: 'found', reference: '1234567890123' });
  });

  it('is ambiguous when a weak read and a clear read disagree', () => {
    const weak: OcrLine = { text: 'Ref No. 1234 567 890128', words: [{ text: '1234', confidence: 90 }, { text: '567', confidence: 90 }, { text: '890128', confidence: 20 }] };
    expect(extractGcashReference([weak, { text: 'Reference No. 1234 567 890123' }])).toEqual({ status: 'not_found', reason: 'ambiguous' });
  });
});
