import { DxfStreamReaderBase } from './DxfStreamReaderBase.js';
import { DxfCode } from '../../../DxfCode.js';

/** 10^0 to 10^22, each an exact double. */
const POWERS_OF_TEN = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11,
  1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
];

/** Veltkamp's splitter for binary64: 2^27 + 1. */
const SPLITTER = 134217729;

/** The bits of one double, to step to its neighbours. */
const STEP_F64 = new Float64Array(1);
const STEP_U32 = new Uint32Array(STEP_F64.buffer);
/** Which of STEP_U32's words holds the low half of the double (0 on little-endian machines). */
const STEP_LOW = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 0 : 1;

/** The next double after a positive finite x, towards +Infinity (`up`) or zero. */
function neighbour(x: number, up: boolean): number {
  STEP_F64[0] = x;
  const lo = STEP_LOW;
  const hi = 1 - lo;
  if (up) {
    if (STEP_U32[lo] === 0xFFFFFFFF) {
      STEP_U32[lo] = 0;
      STEP_U32[hi]++;
    } else {
      STEP_U32[lo]++;
    }
  } else if (STEP_U32[lo] === 0) {
    STEP_U32[lo] = 0xFFFFFFFF;
    STEP_U32[hi]--;
  } else {
    STEP_U32[lo]--;
  }
  return STEP_F64[0];
}

/**
 * The double nearest to (hi × 10^extra + lo) / 10^fraction, for hi below 10^15, extra 1 to 4
 * digits lo, and fraction up to 22, or NaN when it is too close to halfway between two doubles to
 * tell without exact arithmetic (the caller then asks parseFloat).
 *
 * A first guess from one division is within a few units in the last place. Its error is the
 * remainder R = M − c × 10^f, which Dekker's exact products make exact enough: c × 10^f and
 * hi × 10^extra are each held as two doubles that add up to the product, the large halves
 * nearly cancel (Sterbenz: their difference is exact) and what is left is small. c is the
 * answer once |R| is below half the gap to its neighbour on R's side, scaled by 10^f (a power of
 * two times 10^f, exact).
 */
function nearestDecimal(hi: number, extra: number, lo: number, fraction: number): number {
  const scale = POWERS_OF_TEN[extra];
  const tens = POWERS_OF_TEN[fraction];
  // M = hi × 10^extra + lo = mh + ml + lo, exactly.
  const mh = hi * scale;
  let t = SPLITTER * hi;
  const hiH = t - (t - hi);
  const hiL = hi - hiH;
  t = SPLITTER * scale;
  const scaleH = t - (t - scale);
  const scaleL = scale - scaleH;
  const ml = ((hiH * scaleH - mh) + hiH * scaleL + hiL * scaleH) + hiL * scaleL;
  const small = ml + lo;
  t = SPLITTER * tens;
  const tensH = t - (t - tens);
  const tensL = tens - tensH;

  let c = (mh + small) / tens;
  for (let step = 0; step < 4; step++) {
    // c × 10^f = ph + pl, exactly.
    const ph = c * tens;
    t = SPLITTER * c;
    const cH = t - (t - c);
    const cL = c - cH;
    const pl = ((cH * tensH - ph) + cH * tensL + cL * tensH) + cL * tensL;
    const remainder = (mh - ph) + (small - pl);
    const up = remainder > 0;
    const next = neighbour(c, up);
    const half = (up ? next - c : c - next) * 0.5 * tens;
    const distance = Math.abs(remainder);
    // The remainder is exact to well under 1e-6 (a few units in the last place of numbers below
    // 2^16); half the gap is at least 1e-2 for 16 or more significant digits.
    if (distance < half - 1e-6) {
      return c;
    }
    if (distance <= half + 1e-6) {
      return NaN;
    }
    c = next;
  }
  return NaN;
}

export class DxfTextReader extends DxfStreamReaderBase {
  protected get baseStream(): Uint8Array {
    return this._data;
  }

  private _data: Uint8Array;
  private _bytePos: number = 0;

  public constructor(stream: Uint8Array) {
    super();
    this._data = stream;
    this.start();
  }

  public override start(): void {
    super.start();

    this._bytePos = 0;
  }

  public override readNext(): void {
    super.readNext();
    this.position += 2;
  }

  /** Where the last line read starts and ends (its line ending left out). */
  private _lineStart: number = 0;

  private _lineEnd: number = 0;

  /** Whether the last line read is still undecoded (`rawLine` decodes it when asked). */
  private _rawPending: boolean = false;

  /**
   * Moves to the next line. Group codes and whole numbers are read from its bytes, without
   * making it a string: most of a file's lines are those (M10-01 part 2b).
   */
  private nextLine(): void {
    const data = this._data;
    const length = data.length;
    let end = this._bytePos;
    while (end < length && data[end] !== 0x0A) {
      end++;
    }

    this._lineStart = this._bytePos;
    // ReadLine removes line endings, not spaces: SAT continuation chunks
    // (and ordinary text values) may carry significant boundary whitespace.
    this._lineEnd = end > this._bytePos && data[end - 1] === 0x0D ? end - 1 : end;
    this._bytePos = end < length ? end + 1 : end;
    this._rawPending = true;
  }

  protected override rawLine(): string {
    if (this._rawPending) {
      this._rawPending = false;
      this._valueRaw = this.lineString();
    }
    return this._valueRaw;
  }

  /**
   * Short ASCII lines read lately, by a hash of their bytes: a file repeats its subclass markers,
   * entity types and layer names on every entity, and each was a new view and string (M10-01
   * part 4b).
   */
  private readonly _recent: (string | undefined)[] = new Array<string | undefined>(1024);

  /** The last line read as decodeString decodes it. */
  private lineString(): string {
    const data = this._data;
    const start = this._lineStart;
    const end = this._lineEnd;
    const length = end - start;
    // Every code page but UTF-16 decodes ASCII as itself (decodeCadStringAs).
    if (length > 0 && length <= 48 && this.decoderLabel() !== 'utf-16le') {
      let hash = length;
      let ascii = true;
      for (let i = start; i < end; i++) {
        const b = data[i];
        if (b >= 0x80) {
          ascii = false;
          break;
        }
        hash = (Math.imul(hash, 31) + b) | 0;
      }
      if (ascii) {
        const slot = hash & 1023;
        const recent = this._recent[slot];
        if (recent !== undefined && recent.length === length) {
          let same = true;
          for (let i = 0; i < length; i++) {
            if (recent.charCodeAt(i) !== data[start + i]) {
              same = false;
              break;
            }
          }
          if (same) {
            return recent;
          }
        }
        const line = String.fromCharCode.apply(null, data.subarray(start, end) as unknown as number[]);
        this._recent[slot] = line;
        return line;
      }
    }
    return this.decodeString(data.subarray(start, end));
  }

  protected readStringLine(): string {
    this.nextLine();
    return this.rawLine();
  }

  /**
   * parseInt(line, radix) of the next line, read from its bytes when they are ASCII up to its
   * digits and the digits are few enough to add up exactly; otherwise parseInt of the line.
   */
  private lineAsInteger(radix: 10 | 16): number {
    this.nextLine();
    const data = this._data;
    const end = this._lineEnd;
    let i = this._lineStart;
    // UTF-16 lines are not one byte a character.
    if (this.decoderLabel() === 'utf-16le') {
      return parseInt(this.rawLine(), radix);
    }
    // parseInt skips white space first; past ASCII (a no-break space) the line decides.
    while (i < end && (data[i] === 0x20 || (data[i] >= 0x09 && data[i] <= 0x0D))) {
      i++;
    }
    if (i < end && data[i] >= 0x80) {
      return parseInt(this.rawLine(), radix);
    }
    let sign = 1;
    if (i < end && (data[i] === 0x2D || data[i] === 0x2B)) {
      sign = data[i] === 0x2D ? -1 : 1;
      i++;
    }
    // parseInt(s, 16) drops a 0x after the sign.
    if (radix === 16 && i + 1 < end && data[i] === 0x30 && (data[i + 1] | 0x20) === 0x78) {
      i += 2;
    }
    let value = 0;
    let digits = 0;
    for (; i < end; i++) {
      const b = data[i];
      let d: number;
      if (b >= 0x30 && b <= 0x39) {
        d = b - 0x30;
      } else if (radix === 16 && (b | 0x20) >= 0x61 && (b | 0x20) <= 0x66) {
        d = (b | 0x20) - 0x57;
      } else {
        break;
      }
      value = value * radix + d;
      digits++;
    }
    if (digits === 0) {
      return NaN;
    }
    // Up to 15 decimal or 13 hex digits every partial sum is a whole number below 2^53.
    if (digits > (radix === 10 ? 15 : 13)) {
      return parseInt(this.rawLine(), radix);
    }
    return sign * value;
  }

  protected readCode(): DxfCode {
    const value = this.lineAsInteger(10);
    if (!isNaN(value)) {
      return value as DxfCode;
    }

    this.position++;

    return DxfCode.Invalid;
  }

  protected lineAsBool(): boolean {
    const result = this.lineAsInteger(10);
    if (!isNaN(result)) {
      return result > 0;
    }
    return false;
  }

  /**
   * parseFloat of the next line. A decimal of at most 15 digits and no exponent is its digits
   * as a whole number divided by a power of ten, both exact doubles, which one correctly
   * rounded division makes the double parseFloat gives (Clinger's fast path); anything else is
   * parsed as a string.
   */
  protected lineAsDouble(): number {
    this.nextLine();
    const result = this.lineAsDecimal();
    if (!isNaN(result)) {
      return result;
    }
    return 0.0;
  }

  private lineAsDecimal(): number {
    const data = this._data;
    const end = this._lineEnd;
    let i = this._lineStart;
    if (this.decoderLabel() === 'utf-16le') {
      return parseFloat(this.rawLine());
    }
    while (i < end && (data[i] === 0x20 || (data[i] >= 0x09 && data[i] <= 0x0D))) {
      i++;
    }
    let sign = 1;
    if (i < end && (data[i] === 0x2D || data[i] === 0x2B)) {
      sign = data[i] === 0x2D ? -1 : 1;
      i++;
    }
    // The significant digits (from the first that is not 0): up to 15 in `mantissa`, exact, and
    // the 16th to 19th in `rest` (`extra` of them).
    let mantissa = 0;
    let rest = 0;
    let extra = 0;
    let significant = 0;
    let digits = 0;
    let fraction = 0;
    let point = false;
    for (; i < end; i++) {
      const b = data[i];
      if (b >= 0x30 && b <= 0x39) {
        digits++;
        if (point) {
          fraction++;
        }
        if (significant === 0 && b === 0x30) {
          continue;
        }
        significant++;
        if (significant <= 15) {
          mantissa = mantissa * 10 + (b - 0x30);
        } else {
          rest = rest * 10 + (b - 0x30);
          extra++;
        }
      } else if (b === 0x2E && !point) {
        point = true;
      } else {
        break;
      }
    }
    // An exponent, Infinity, a no-break space, more than 19 significant digits or 22 decimals:
    // as parseFloat reads it.
    if (
      digits === 0 ||
      significant > 19 ||
      fraction > 22 ||
      (i < end && (data[i] === 0x45 || data[i] === 0x65 || data[i] >= 0x80))
    ) {
      return parseFloat(this.rawLine());
    }
    if (extra === 0) {
      return (sign * mantissa) / POWERS_OF_TEN[fraction];
    }
    // 16 to 19 digits, as AutoCAD and acad-ts write a double that needs them (M10-01 part 4b).
    const value = nearestDecimal(mantissa, extra, rest, fraction);
    return Number.isNaN(value) ? parseFloat(this.rawLine()) : sign * value;
  }

  protected lineAsShort(): number {
    const result = this.lineAsInteger(10);
    if (!isNaN(result)) {
      return result;
    }
    return 0;
  }

  protected lineAsInt(): number {
    const result = this.lineAsInteger(10);
    if (!isNaN(result)) {
      return result;
    }
    return 0;
  }

  protected lineAsLong(): number {
    const result = this.lineAsInteger(10);
    if (!isNaN(result)) {
      return result;
    }
    return 0;
  }

  protected lineAsHandle(): number {
    const result = this.lineAsInteger(16);
    if (!isNaN(result)) {
      return result;
    }
    return 0;
  }

  protected lineAsBinaryChunk(): Uint8Array {
    const str = this.readStringLine();
    const bytes: number[] = [];

    for (let i = 0; i < str.length; i += 2) {
      const hex = str.substring(i, i + 2);
      const result = parseInt(hex, 16);
      if (!isNaN(result)) {
        bytes.push(result);
      } else {
        return new Uint8Array(0);
      }
    }

    return new Uint8Array(bytes);
  }
}
