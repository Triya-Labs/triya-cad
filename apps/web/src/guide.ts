// The "Coming from AutoCAD" guide (M7-07, UI_SPEC.md §10): what works as in AutoCAD, what is
// different, files and red-lining a PDF. The start screen shows it in a dialog and the help pages
// (M10-04) as a page; every command, alias and key it names is checked against the registry and
// the keyboard map (apps/web/test/start-screen.test.ts).

/** A command the guide names, with the aliases it shows (each one Triya's, start-screen.test). */
export interface GuideCommand {
  readonly name: string;
  readonly aliases?: readonly string[];
}

/** A key the guide names, with the keyboard map action it does by default. */
export interface GuideKey {
  readonly key: string;
  readonly action: string;
  readonly label: string;
}

export interface GuideItem {
  readonly text: string;
  readonly commands?: readonly GuideCommand[];
  readonly keys?: readonly GuideKey[];
}

export interface GuideSection {
  readonly title: string;
  readonly items: readonly GuideItem[];
}

/** The "Coming from AutoCAD" guide (UI_SPEC.md §10). */
export const GUIDE: readonly GuideSection[] = [
  {
    title: 'What works as in AutoCAD',
    items: [
      {
        text: 'Type commands and their aliases at the command line; they ask the same prompts, with the same options.',
        commands: [
          { name: 'LINE', aliases: ['L'] },
          { name: 'CIRCLE', aliases: ['C'] },
          { name: 'OFFSET', aliases: ['O'] },
          { name: 'TRIM', aliases: ['TR'] },
          { name: 'MOVE', aliases: ['M'] },
          { name: 'COPY', aliases: ['CO'] },
          { name: 'DIMLINEAR', aliases: ['DLI'] },
          { name: 'HATCH', aliases: ['H'] },
        ],
      },
      {
        text: 'Object snaps, Ortho, polar and object snap tracking, Dynamic Input, grips and selection windows, on their usual keys.',
        keys: [
          { key: 'F3', action: 'drafting:osnap', label: 'Object Snap' },
          { key: 'F8', action: 'drafting:ortho', label: 'Ortho' },
          { key: 'F10', action: 'drafting:polar', label: 'Polar' },
          { key: 'F11', action: 'drafting:otrack', label: 'Object Snap Tracking' },
          { key: 'F12', action: 'dyn', label: 'Dynamic Input' },
        ],
      },
      {
        text: 'The Properties palette, the command history and the command line where you expect them; Ctrl+K finds any command, setting or action by name.',
        keys: [
          { key: 'Ctrl+1', action: 'properties', label: 'Properties' },
          { key: 'F2', action: 'history', label: 'Command History' },
          { key: 'Ctrl+9', action: 'commandline', label: 'Command line' },
          { key: 'Ctrl+K', action: 'palette', label: 'Command palette' },
        ],
      },
      {
        text: 'Layers, blocks and attributes, xrefs, layouts and viewports, page setups and plot style tables work at AutoCAD depth. Your own aliases and keys can be set in Options.',
        commands: [
          { name: 'LAYER', aliases: ['LA'] },
          { name: 'INSERT', aliases: ['I'] },
          { name: 'XREF', aliases: ['XR'] },
          { name: 'OPTIONS', aliases: ['OP'] },
        ],
      },
    ],
  },
  {
    title: 'Files',
    items: [
      {
        text: 'Opens DXF files of any version, and DWG files from R13 to 2018 as well as it can.',
      },
      {
        text: 'Saves DXF only, as AutoCAD 2018 DXF (AC1032), which AutoCAD and most CAD programs open. A drawing opened from a DWG or an older DXF is saved as a new .dxf; the original is never overwritten.',
        commands: [{ name: 'QSAVE' }, { name: 'SAVEAS' }],
      },
      {
        text: 'Plots to PDF, with your own .ctb and .stb plot style tables.',
        commands: [{ name: 'PLOT' }],
        keys: [{ key: 'Ctrl+P', action: 'command:PLOT', label: 'Plot' }],
      },
      {
        text: 'SHX fonts a drawing names are drawn with Triya’s own stroke fonts; TrueType fonts come from this device or the font files you drop on the window.',
      },
      {
        text: 'Hatch patterns and linetypes are Triya’s own, but AutoCAD’s names work: ANSI31, ANSI37, AR-CONC, NET and the ISO patterns hatch with the matching Triya pattern, and DASHED, HIDDEN, CENTER and PHANTOM load from the linetype file for the drawing’s units.',
        commands: [{ name: 'HATCH' }, { name: 'LINETYPE' }],
      },
    ],
  },
  {
    title: 'What is different',
    items: [
      { text: '2D only: no 3D modelling, and no LISP, VBA or CUI customization.' },
      {
        text: 'Annotative objects show and save as drawn, but new objects cannot be made annotative yet.',
      },
      {
        text: 'No account and no cloud: your drawings never leave this device. Unsaved work is autosaved in the browser and offered back if the page closes.',
      },
      { text: 'Installed, it works offline.' },
    ],
  },
  {
    title: 'Red-lining a PDF',
    items: [
      {
        text: 'Open PDF… on the start screen opens the PDF in a new drawing at its printed size. Calibrate scale takes two picks on the page and the distance they really are.',
        commands: [{ name: 'PDFATTACH' }, { name: 'SCALE', aliases: ['SC'] }],
      },
      {
        text: 'Then mark it up on layer REDLINE, in red: the card’s Revision Cloud, Text and Leader draw over the page, and Plot… plots the page with the markup.',
        commands: [
          { name: 'REVCLOUD' },
          { name: 'MTEXT', aliases: ['T'] },
          { name: 'MLEADER', aliases: ['MLD'] },
          { name: 'PLOT' },
        ],
      },
    ],
  },
];
