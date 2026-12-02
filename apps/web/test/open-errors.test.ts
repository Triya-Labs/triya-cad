// M11-08 (B-006): a file that does not open is reported in plain words, by what its first bytes
// say it is, never with the reader's parser internals.
import { describe, expect, it } from 'vitest';
import { openFailure } from '../src/open-errors';

const bytes = (s: string) => new TextEncoder().encode(s);
const PARSER = new Error('Invalid dxf code with value 0, at line 579.');
const SEEKER = new TypeError("Cannot read properties of undefined (reading 'seeker')");

describe('openFailure (M11-08, B-006)', () => {
  it('names a file that is not a drawing at all', () => {
    expect(openFailure('notes.txt', PARSER, bytes('Meeting notes\nbring drawings\n'))).toBe(
      'notes.txt is not a DXF or DWG file.',
    );
    expect(openFailure('bad-text.dxf', PARSER, bytes('hello'))).toBe(
      'bad-text.dxf is not a DXF or DWG file.',
    );
  });

  it('names an empty file', () => {
    expect(openFailure('empty.dxf', PARSER, new Uint8Array())).toBe(
      'empty.dxf is empty: it holds no drawing.',
    );
  });

  it('calls a DXF that breaks off damaged or incomplete', () => {
    const cut = '  0\r\nSECTION\r\n  2\r\nHEADER\r\n  9\r\n$ACADVER\r\n  1\r\nAC10';
    expect(openFailure('cut.dxf', PARSER, bytes(cut))).toBe(
      'cut.dxf is damaged or incomplete: it could not be read as a DXF file.',
    );
    const commented = '999\ndxfrw 1.0\n0\nSECTION\n2\nHEADER\n';
    expect(openFailure('c.dxf', PARSER, bytes(commented))).toMatch(/is damaged or incomplete/);
    const binary = bytes('AutoCAD Binary DXF\r\n\x1a\0\0\0SECTION');
    expect(openFailure('b.dxf', PARSER, binary)).toBe(
      'b.dxf is damaged or incomplete: it could not be read as a DXF file.',
    );
  });

  it('calls a DWG that breaks off damaged or incomplete', () => {
    expect(openFailure('cut.dwg', SEEKER, bytes('AC1032\0\0\0\0\0\x01'))).toBe(
      'cut.dwg is damaged or incomplete: it could not be read as a DWG file.',
    );
  });

  it('names a DWG version the reader does not read', () => {
    const e = new Error('File version not supported: 3');
    expect(openFailure('old.dwg', e, bytes('AC1003\0\0'))).toBe(
      'old.dwg is a DWG version Triya cannot open (AC1003).',
    );
  });

  it('never shows the reader’s message', () => {
    for (const b of ['', 'x', '0\nSECTION\n', 'AC1027']) {
      const m = openFailure('f.dxf', PARSER, bytes(b));
      expect(m).not.toMatch(/Invalid dxf code|line 579/);
    }
  });
});
