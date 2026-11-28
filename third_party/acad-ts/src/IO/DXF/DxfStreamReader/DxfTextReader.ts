import { DxfStreamReaderBase } from './DxfStreamReaderBase.js';
import { DxfCode } from '../../../DxfCode.js';

/** 10^0 to 10^15, each an exact double. */
const POWERS_OF_TEN = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15];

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
      this._valueRaw = this.decodeString(this._data.subarray(this._lineStart, this._lineEnd));
    }
    return this._valueRaw;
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
    let mantissa = 0;
    let digits = 0;
    let fraction = 0;
    let point = false;
    for (; i < end; i++) {
      const b = data[i];
      if (b >= 0x30 && b <= 0x39) {
        mantissa = mantissa * 10 + (b - 0x30);
        digits++;
        if (point) {
          fraction++;
        }
      } else if (b === 0x2E && !point) {
        point = true;
      } else {
        break;
      }
    }
    // An exponent, Infinity, a no-break space or too many digits: as parseFloat reads it.
    if (
      digits === 0 ||
      digits > 15 ||
      (i < end && (data[i] === 0x45 || data[i] === 0x65 || data[i] >= 0x80))
    ) {
      return parseFloat(this.rawLine());
    }
    return (sign * mantissa) / POWERS_OF_TEN[fraction];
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
