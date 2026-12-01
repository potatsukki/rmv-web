/**
 * GCash reference numbers on the customer's payment form (2026-12-01).
 *
 * GCash prints the reference in groups ("Ref No. 9046 938 268510"). The server drops spaces too,
 * so "9046 938 268510" and "9046938268510" are the same reference everywhere. The reference is
 * kept as a string so leading zeros survive. The 13-digit rule is the existing server rule
 * (`gcash.validation.ts`); no new length is introduced here.
 */
export const GCASH_REFERENCE_LENGTH = 13;
const GCASH_REFERENCE_PATTERN = /^\d{13}$/;

export function normalizeGcashReference(value: string) {
  return value.replace(/\s+/g, '');
}

export function isValidGcashReference(value: string) {
  return GCASH_REFERENCE_PATTERN.test(normalizeGcashReference(value));
}

/** One OCR line, with per-word confidence (0–100) when the OCR engine reports it. */
export interface OcrWord {
  text: string;
  confidence?: number;
}
export interface OcrLine {
  text: string;
  confidence?: number;
  words?: OcrWord[];
}

export type GcashReferenceExtraction =
  | { status: 'found'; reference: string }
  | { status: 'not_found'; reason: 'no_label' | 'no_number' | 'ambiguous' | 'low_confidence' };

/** Below this word confidence a digit may be misread, so the customer types the number instead. */
export const MIN_REFERENCE_CONFIDENCE = 60;

/**
 * "Ref No." / "Ref. No." / "RefNo" / "Ref #" / "Reference No." / "Reference Number" (any case).
 * "ref" must stand alone or be followed by No/Num/Number, so words like "Reflect" never match.
 */
const REFERENCE_LABEL = /\bref(?:erence)?(?=\b|no\b|num(?:ber)?\b)\s*[.,:]?\s*(?:(?:no|num(?:ber)?)\b\s*[.,:]?|#)?/gi;
const LEADING_SEPARATORS = /^[\s.,:#-]*/;
const DIGITS_ONLY = /^\d+$/;

/**
 * Reads the space-separated digit groups right after a label: "9046 938 268510 Nov 06, 2026" →
 * "9046938268510". Groups are added until exactly 13 digits end on a group boundary; whatever comes
 * after a following space (a date, a time) is ignored.
 * Every group up to the 13th digit must be digits only. A letter, punctuation or more digits stuck to
 * a group ("1234567890123-4", "1234 567 890123O", "1234567890123.4") make the number unclear, so
 * nothing is returned and the customer types it. Fewer digits, or a group running past 13, also
 * return nothing. Letters are never turned into digits (no O→0 or l→1).
 */
function readReferenceDigits(text: string): string | null {
  const groups = text.replace(LEADING_SEPARATORS, '').split(/\s+/).filter(Boolean);
  let digits = '';
  for (const group of groups) {
    if (!DIGITS_ONLY.test(group)) return null;
    digits += group;
    if (digits.length === GCASH_REFERENCE_LENGTH) return digits;
    if (digits.length > GCASH_REFERENCE_LENGTH) return null;
  }
  return null;
}

/** Lowest confidence among the words that spell the reference, or null when it cannot be told. */
function referenceConfidence(line: OcrLine, reference: string): number | null {
  const words = line.words ?? [];
  for (let start = 0; start < words.length; start += 1) {
    let digits = '';
    let lowest = Number.POSITIVE_INFINITY;
    for (let index = start; index < words.length; index += 1) {
      const word = words[index]!;
      const wordDigits = (word.text.match(/\d+/g) ?? []).join('');
      if (!wordDigits) break;
      digits += wordDigits;
      lowest = Math.min(lowest, typeof word.confidence === 'number' ? word.confidence : Number.POSITIVE_INFINITY);
      if (!reference.startsWith(digits)) break;
      if (digits === reference) return Number.isFinite(lowest) ? lowest : null;
    }
  }
  return typeof line.confidence === 'number' ? line.confidence : null;
}

/**
 * Finds the GCash reference next to its label in OCR text, never "the first number on the page":
 * phone numbers, amounts and dates sit on other lines or after the reference. The number may be
 * on the label's own line or, when the label ends the line, at the start of the next line.
 * Two different numbers, a short/long number, or a weakly read number all fall back to manual entry.
 */
export function extractGcashReference(lines: OcrLine[]): GcashReferenceExtraction {
  let sawLabel = false;
  let sawLowConfidence = false;
  const candidates = new Set<string>();

  lines.forEach((line, index) => {
    for (const label of line.text.matchAll(REFERENCE_LABEL)) {
      sawLabel = true;
      const after = line.text.slice((label.index ?? 0) + label[0].length);
      let source: OcrLine = line;
      let reference = readReferenceDigits(after);
      const next = lines[index + 1];
      if (!reference && !after.replace(LEADING_SEPARATORS, '').trim() && next) {
        reference = readReferenceDigits(next.text.trimStart());
        source = next;
      }
      if (!reference) continue;
      const confidence = referenceConfidence(source, reference);
      if (confidence !== null && confidence < MIN_REFERENCE_CONFIDENCE) {
        sawLowConfidence = true;
        candidates.add(`low:${reference}`);
        continue;
      }
      candidates.add(reference);
    }
  });

  const accepted = [...candidates].filter((value) => !value.startsWith('low:'));
  const distinct = new Set([...candidates].map((value) => value.replace(/^low:/, '')));
  if (accepted.length === 1 && distinct.size === 1) return { status: 'found', reference: accepted[0]! };
  if (distinct.size > 1) return { status: 'not_found', reason: 'ambiguous' };
  if (sawLowConfidence) return { status: 'not_found', reason: 'low_confidence' };
  return { status: 'not_found', reason: sawLabel ? 'no_number' : 'no_label' };
}
