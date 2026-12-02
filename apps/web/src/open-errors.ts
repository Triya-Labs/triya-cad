// Why a drawing did not open, in words a drafter can act on (M11-08, B-006). The reader's own
// message ("Invalid dxf code with value 0, at line 1.", "Cannot read properties of undefined
// (reading 'seeker')") says where its parser stopped, not what is wrong with the file; the file's
// first bytes say that: nothing at all, not a drawing, a DWG version Triya does not read, or a
// DXF or DWG that starts as one and breaks off or is damaged further in. The start screen's own
// "… is not a PDF file Triya can open." sets the style.

/** A DWG's version magic (`AC1032`, `AC1009`, … `MC0.0` for R1.x), as `detectFormat` reads it. */
const DWG_MAGIC = /^(AC\d{4}|AC\d\.\d\d|MC0\.0)/;

/** The sentinel a binary DXF starts with (AutoCAD DXF reference, "Binary DXF Files"). */
const BINARY_DXF = 'AutoCAD Binary DXF';

/** The reader's refusal of a DWG version it has no reader for (acad-ts CadNotSupportedException). */
const UNSUPPORTED = /version not (supported|recognized)/i;

const ascii = (bytes: Uint8Array, n: number): string =>
  String.fromCharCode(...bytes.subarray(0, Math.min(n, bytes.length)));

/**
 * An ASCII DXF begins with a group code 0 (or 999, a comment) and a SECTION a few lines on
 * (AutoCAD DXF reference, "General DXF File Structure"); only its first lines are looked at.
 */
function looksLikeAsciiDxf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const lines = head.split(/\r?\n/).map((l) => l.trim());
  const first = lines.findIndex((l) => l !== '');
  if (first < 0 || (lines[first] !== '0' && lines[first] !== '999')) return false;
  return lines.slice(first, first + 12).some((l) => l.toUpperCase() === 'SECTION');
}

/** The message shown when the file `name`, holding `bytes`, could not be opened (`e`). */
export function openFailure(name: string, e: unknown, bytes: Uint8Array | undefined): string {
  if (bytes === undefined) return `${name} could not be read.`;
  if (bytes.length === 0) return `${name} is empty: it holds no drawing.`;
  const magic = DWG_MAGIC.exec(ascii(bytes, 6))?.[1];
  if (magic !== undefined) {
    const reason = e instanceof Error ? e.message : String(e);
    if (UNSUPPORTED.test(reason)) return `${name} is a DWG version Triya cannot open (${magic}).`;
    return `${name} is damaged or incomplete: it could not be read as a DWG file.`;
  }
  if (ascii(bytes, BINARY_DXF.length) === BINARY_DXF || looksLikeAsciiDxf(bytes))
    return `${name} is damaged or incomplete: it could not be read as a DXF file.`;
  return `${name} is not a DXF or DWG file.`;
}
