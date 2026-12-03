// The help's manual (M10-17): the topics beside the command reference and the keyboard card,
// written as data in the markup of `text.ts` so the pages, the search across all of help and the
// tests read one source. Every {COMMAND} named here must be a command Triya has, with a row in the
// command reference, and every link must reach a topic or section (help-manual.test.ts), so the
// manual cannot name what the app does not do. The pages are for drafters: what to do and where,
// not how Triya is built.

export type ManualPage = 'home' | 'workflows' | 'settings' | 'files' | 'privacy';

export interface ManualSection {
  /** The anchor: `#<topic>/<id>`. */
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  /** One bullet each. */
  readonly items: readonly string[];
}

export interface ManualTopic {
  readonly id: ManualPage;
  readonly title: string;
  readonly intro: string;
  readonly sections: readonly ManualSection[];
}

const GETTING_STARTED: ManualTopic = {
  id: 'home',
  title: 'Getting started',
  intro:
    'Triya CAD is 2D drafting in the browser: it opens DXF and DWG drawings, works the way AutoCAD does, and saves DXF. Everything happens on this device.',
  sections: [
    {
      id: 'the-window',
      title: 'The window',
      items: [
        'The title bar has New, Open, Save, Save As..., Plot..., Undo and Redo, Report issue and Settings. Under the ribbon, a tab for each drawing open.',
        'The ribbon groups the commands in tabs as AutoCAD does: Home, Insert, Annotate, Parametric, View, Output, Layout and Tools. A narrow window folds panels into menus; the Home tab’s Draw, Modify and Annotation panels always stay whole.',
        'The drawing area shows the model or a layout; the tabs under it switch between Model and the layouts. Palettes (Properties, Layers, References, Library and more) open as tabs of one stack beside the drawing, from the palette rail or their keys; on a short window the rail’s last palettes are under its » button.',
        'The command line is under the drawing and the status bar at the foot of the window, with the coordinates and the drafting aids. [[Ctrl+0]] is Clean Screen: the drawing alone.',
      ],
    },
    {
      id: 'open-and-save',
      title: 'Open and save',
      items: [
        'Open a drawing with Open drawing... on the start screen, [[Ctrl+O]], or drop DXF and DWG files on the window. New drawing starts from a template: Triya ISO (millimetres) or Triya ANSI (inches), or one of your own.',
        '[[Ctrl+S]] saves as AutoCAD 2018 DXF (AC1032). In Chrome and Edge the file is saved in place; in Firefox and Safari it is downloaded. A drawing opened from a DWG or an older DXF is saved as a new .dxf. See [Files and formats](#files).',
        'Unsaved work is autosaved in the browser and offered back if the page closes.',
      ],
    },
    {
      id: 'command-line',
      title: 'The command line',
      items: [
        'Type a command or its alias (`L` for {LINE}) and press [[Enter]] or [[Space]]. The command asks its prompts there; the options in square brackets are taken by typing their capital letters, or by clicking them.',
        '[[Esc]] cancels. [[Enter]] at `Command:` repeats the last command. [[↑]] and [[↓]] recall what you typed, [[F2]] shows the history.',
        'Dynamic Input ([[F12]]) shows the prompt and its fields at the cursor. [[Ctrl+K]] finds any command, setting or action by name.',
        'Right-click the drawing for its shortcut menu: at `Command:` Repeat, Recent Input, the clipboard, Undo, Pan and Zoom; with objects selected Erase, Move, Copy, Scale, Rotate and Properties; in a command Enter, Cancel and the prompt’s options. Options > User Preferences > Right-click Customization makes a right-click [[Enter]] instead.',
        "Commands marked transparent in the [command reference](#commands) run inside another one with an apostrophe: `'ZOOM`.",
        'A system variable’s name typed at `Command:` asks for its new value, as {SETVAR} does. See [System variables](#settings/system-variables).',
      ],
    },
    {
      id: 'drawing-precisely',
      title: 'Drawing precisely',
      items: [
        'Object snaps ([[F3]]), Ortho ([[F8]]), Polar tracking ([[F10]]) and object snap tracking ([[F11]]) are on the status bar. Shift+right-click at a point prompt opens the object snap menu.',
        'Points are typed as `x,y`, `@dx,dy` relative to the last point (the last vertex drawn, or the grip picked) or `@distance<angle`. With Dynamic Input on, a second point typed is relative unless it starts with `#`.',
        'A distance typed alone at a point prompt goes that far towards the cursor: direct distance entry, with Ortho or Polar keeping the direction. On an object snap tracking or Extension path it goes that far along the path from the point acquired, as its tooltip measures.',
        'Snap ([[F9]]) and the grid ([[F7]]) are set in [Drafting Settings](#settings/drafting-settings).',
      ],
    },
    {
      id: 'selecting',
      title: 'Selecting',
      items: [
        'Click an object to select it. Drag left to right for a window (objects inside it), right to left for a crossing (objects it touches). Shift+click removes, [[Ctrl+A]] selects everything.',
        'Selected objects show grips: drag one to stretch or move that point. The Properties palette ([[Ctrl+1]]) edits them. [[Delete]] erases them, as {ERASE} does; so does [[Backspace]] (a Mac keyboard’s delete key) while the command line is empty.',
        'At a Select objects prompt the AutoCAD options work: `W`, `C`, `F` (fence), `WP`, `CP`, `L` (last), `P` (previous), `ALL` and `R` to remove.',
      ],
    },
    {
      id: 'navigating',
      title: 'Moving around the drawing',
      items: [
        'The mouse wheel zooms about the cursor; dragging with the wheel or middle button pans.',
        '{ZOOM} (`Z`) has Extents, Window, Previous and the rest of AutoCAD’s options; {PAN} (`P`) pans with the left button. Both are transparent.',
        '{VIEW} saves and restores named views.',
      ],
    },
    {
      id: 'undo-and-recovery',
      title: 'Undo and recovery',
      items: [
        '[[Ctrl+Z]] undoes, [[Ctrl+Y]] redoes, as {U} and {REDO}; {UNDO} undoes several steps or back to a mark.',
        'A recovery copy of each changed drawing is kept on this device a few seconds after its last edit. After a crash Triya offers it back; {DRAWINGRECOVERY} lists them.',
      ],
    },
    {
      id: 'plotting',
      title: 'Plotting',
      items: [
        '{PLOT} ([[Ctrl+P]]) plots the model or a layout to PDF, with page setups and your own .ctb and .stb plot style tables. See [Plotting and publishing](#workflows/plotting).',
      ],
    },
    {
      id: 'getting-help',
      title: 'Getting help',
      items: [
        'Press [[F1]] while a command runs to see it in the [command reference](#commands); [[F1]] at `Command:`, {HELP}, Tools > Help > Help and the start screen’s Learn links open these pages in a browser tab of their own.',
        'Search help, at the top of every page, looks through every topic and command.',
        'The [workflows](#workflows) take a job from start to end; the [keyboard card](#keys) lists the keys and aliases; [Coming from AutoCAD](#autocad) says what is the same and what differs.',
      ],
    },
  ],
};

const WORKFLOWS: ManualTopic = {
  id: 'workflows',
  title: 'Workflows',
  intro:
    'How the everyday jobs are done, with the commands that do them. Each command links to its row in the command reference, with its aliases, options and place on the ribbon.',
  sections: [
    {
      id: 'drawing',
      title: 'Drawing',
      items: [
        '{LINE}, {PLINE}, {CIRCLE}, {ARC}, {RECTANG}, {POLYGON}, {ELLIPSE} and {SPLINE} draw the shapes; {XLINE} and {RAY} construction lines; {POINT}, {DIVIDE} and {MEASURE} points; {DONUT}, {REVCLOUD} and {WIPEOUT} the rest of the Draw panel.',
        'Each asks for its points at the command line or Dynamic Input: click, snap or type them (see [Drawing precisely](#home/drawing-precisely)).',
        'New objects go on the current layer with the current color, linetype and lineweight, set on the Home tab’s Layers and Properties panels.',
      ],
    },
    {
      id: 'modifying',
      title: 'Modifying',
      items: [
        '{MOVE}, {COPY}, {ROTATE}, {SCALE}, {MIRROR} and {STRETCH} take objects and a base point; {OFFSET} draws parallel copies; {ARRAY} makes rectangular, polar and path arrays that stay editable.',
        '{TRIM} and {EXTEND} cut and stretch to other objects; {FILLET} and {CHAMFER} round and bevel corners; {BREAK}, {JOIN} and {LENGTHEN} split, join and resize.',
        '{PEDIT} and {SPLINEDIT} edit polylines and splines; {EXPLODE} breaks blocks and polylines into their parts; {OVERKILL} removes duplicates.',
        '{MATCHPROP} copies the properties of one object to others; {PROPERTIES} ([[Ctrl+1]]) shows and edits everything an object has, several at a time.',
        '{GROUP} keeps objects together for selection; {DRAWORDER} puts objects in front of or behind others.',
        'Copy and paste between drawings with [[Ctrl+C]] and [[Ctrl+V]]; [[Ctrl+Shift+V]] pastes as a block and {PASTEORIG} at the same coordinates.',
        'Pasted into a drawing in other units (millimetres into inches), objects are scaled to keep their size and the command line says so; dimensions keep their text and arrow size and show what they measure in the new units.',
      ],
    },
    {
      id: 'selecting',
      title: 'Selecting and inquiry',
      items: [
        '{QSELECT} selects by type and property, {SELECTSIMILAR} the objects like the one picked, {FILTER} by a saved list of conditions. [[Ctrl+W]] turns on selection cycling for overlapping objects.',
        '{DIST}, {ID}, {AREA} and {MEASUREGEOM} measure; {LIST} shows what an object holds.',
      ],
    },
    {
      id: 'text',
      title: 'Text and tables',
      items: [
        '{TEXT} places single-line text, typed in place; {MTEXT} opens the text editor with its toolbar, ruler, tabs and columns. Double-click text to edit it.',
        '{STYLE} sets the text styles: their font, height and width. SHX fonts a drawing names are drawn with Triya’s stroke fonts; TrueType fonts come from this device or the files you add (see [Your own files](#files/support-files)).',
        '{FIND} finds and replaces text; {SPELL} checks spelling; {FIELD} inserts values that update, such as the date or the file name.',
        '{TABLE} inserts a table, {TABLESTYLE} sets its look; click a cell to type in it, and the Table Cell tab merges, sizes and formats cells.',
      ],
    },
    {
      id: 'dimensions',
      title: 'Dimensions and leaders',
      items: [
        '{DIMLINEAR}, {DIMALIGNED}, {DIMANGULAR}, {DIMRADIUS}, {DIMDIAMETER}, {DIMARC} and {DIMORDINATE} measure what you pick; {DIMCONTINUE} and {DIMBASELINE} carry on from the last one, and {QDIM} dimensions several objects at once.',
        'Dimensions follow the objects they measure as they change; {DIMREASSOCIATE} attaches one again.',
        '{DIMSTYLE} is the Dimension Style Manager, with AutoCAD’s tabs: Lines, Symbols and Arrows, Text, Fit, Primary Units, Alternate Units and Tolerances. {DIMOVERRIDE} and the Properties palette change one dimension only.',
        '{MLEADER} draws a multileader with text or a block, styled by {MLEADERSTYLE}; {MLEADERALIGN} and {MLEADERCOLLECT} tidy them. {TOLERANCE} adds a feature control frame, {CENTERMARK} and {CENTERLINE} centre marks and lines.',
      ],
    },
    {
      id: 'hatches',
      title: 'Hatches',
      items: [
        '{HATCH} fills an area picked inside a boundary, or the objects selected, with a pattern, a solid fill or a {GRADIENT}. The Hatch and Gradient dialog sets the pattern, scale, angle, islands and associativity.',
        'An associative hatch follows its boundary as it is edited; {HATCHEDIT} or a double-click changes it.',
        'The patterns are Triya’s own (TRIYA_LINES45 and the rest); AutoCAD’s names for the same patterns work too, in the ANSI, ISO and Other Predefined tabs of the pattern palette and at the command line: ANSI31 hatches with TRIYA_LINES45’s lines and keeps the name ANSI31.',
        'Your own .pat files add patterns (see [Your own files](#files/support-files)).',
      ],
    },
    {
      id: 'layers',
      title: 'Layers and properties',
      items: [
        '{LAYER} (`LA`) opens the Layers palette: New Layer, Delete Layer and Set Current, and each layer’s On, Freeze, Lock, Plot, Color, Linetype, Lineweight and Transparency, edited in the row (On, Freeze, Lock and Plot are icons: a click turns them). Search and the filters tree (» beside the list opens it) narrow a long list.',
        '{LAYISO}, {LAYOFF}, {LAYFRZ}, {LAYLCK} and their opposites act on the layers of objects you pick; {LAYMCUR} makes an object’s layer current; {LAYMRG} and {LAYDEL} merge and delete layers; {LAYWALK} steps through them.',
        '{LAYERSTATE} saves the layers’ settings as layer states, restores them, and imports and exports .las files.',
        '{LINETYPE} loads linetypes and sets {LTSCALE}; {LWEIGHT} sets the lineweights and whether they show (LWT on the status bar).',
        'Load... and `-LINETYPE` offer the drafting linetypes (CENTER, DASHED, HIDDEN, PHANTOM and their 2 and X2 sizes) for the drawing’s units first: triya-drafting-iso.lin in a millimetre drawing, triya-drafting.lin in an inch one (`MEASUREMENT`), as AutoCAD offers acadiso.lin or acad.lin.',
        'In a layout viewport, {VPLAYER} and the palette’s VP columns freeze or recolor a layer in that viewport only.',
      ],
    },
    {
      id: 'blocks',
      title: 'Blocks and attributes',
      items: [
        '{BLOCK} makes a block from objects, {INSERT} places one, {WBLOCK} writes one to a file of its own.',
        '{BEDIT} opens the block editor; {REFEDIT} edits a block or xref in place.',
        '{ATTDEF} defines attributes, the fields a block asks for as it is inserted; {EATTEDIT} or a double-click edits their values; {BATTMAN} manages a block’s attributes and {ATTSYNC} brings its inserts up to date.',
        'Dynamic blocks made in AutoCAD show and save as they are; the block editor does not open them, so edit them in AutoCAD.',
        '{ADCENTER} ([[Ctrl+2]]) is DesignCenter: drag blocks, layers and styles from other drawings into this one. The {LIBRARY} palette holds ready-made symbols and your own.',
      ],
    },
    {
      id: 'references',
      title: 'References: xrefs, images and PDFs',
      items: [
        '{XATTACH} attaches another drawing as an xref, {IMAGEATTACH} a picture and {PDFATTACH} a PDF page as an underlay. {EXTERNALREFERENCES} (`ER`) lists them with their status: Loaded, Not found or Unloaded.',
        'A browser cannot read a file by its path, so Triya asks for the files a drawing refers to: drop them on the window with the drawing, or use Find files... or Choose folder... in the External References palette.',
        '{XCLIP}, {IMAGECLIP} and {PDFCLIP} clip what shows; {IMAGEADJUST} sets brightness, contrast and fade; {TRANSPARENCY} makes an image’s background clear; {ULAYERS} turns a PDF’s layers on and off.',
        '{XBIND} binds an xref into the drawing, so it no longer needs its file.',
        'A drawing with no units, inserted or attached into one with units, asks what units it was drawn in and is scaled by them.',
      ],
    },
    {
      id: 'layouts',
      title: 'Layouts and viewports',
      items: [
        'A layout is a sheet of paper; its viewports show the model at a scale. The tabs under the drawing switch between Model and the layouts, and a drawing saved on a layout opens on it, as in AutoCAD; the + after the last tab adds a layout, and {LAYOUT} adds, copies, renames and deletes them. A new drawing from Triya ISO or Triya ANSI has Layout1 and Layout2, each an A3 (or Tabloid) sheet with one viewport, which zooms to the drawing the first time the layout is shown once something is drawn; {PAGESETUP} applies another sheet size (ISO A4 to A0, ANSI A to E), and {INSERT} places the TRIYA-TITLE-BLOCK and TRIYA-REVISION-TABLE blocks.',
        '{MVIEW} and {VPORTS} make viewports; double-click inside one (or {MSPACE}) to work in the model through it, outside (or {PSPACE}) to return to the paper. {VPMAX} enlarges the viewport to the drawing area for a while.',
        'Each viewport keeps its scale. With a viewport made current, or selected on the paper, the status bar shows its scale: pick one of the drawing’s scales from its list, and the padlock beside it locks the viewport’s display so the scale cannot change by accident (a locked viewport’s list is greyed until it is unlocked). The Properties palette ([[Ctrl+1]]) shows the same as Standard scale, Custom scale (paper units per model unit, or typed as 1:75) and Display locked, with On and Clipped. On the Model tab the status bar’s annotation scale sets the scale annotative text and dimensions show at.',
        '{PAGESETUP} sets each layout’s paper, plot area, scale and plot style table, kept for every plot.',
      ],
    },
    {
      id: 'plotting',
      title: 'Plotting and publishing',
      items: [
        '{PLOT} ([[Ctrl+P]]) plots the space shown to a PDF: paper size, plot area (Layout, Extents, Display, Limits or Window), scale, offset, orientation and plot style table, as AutoCAD’s Plot dialog has them. Picking a plot style table ticks Plot with plot styles; with that unticked the table is not used, and the dialog says so.',
        '{PREVIEW} shows the sheet as it will plot. The PREVIEW button on the status bar does too.',
        'Plot style tables (.ctb by color, .stb by name) set pens: AutoCAD’s standard ones come with Triya, and your own are added in Options > Plot and Publish.',
        '{PUBLISH} plots several layouts, from this drawing and others, into one PDF with a bookmark for each sheet, or to SVG or PNG files; the sheet list saves as a .dsd file.',
        '{EXPORTPDF} saves the layout as a PDF and {EXPORT} as PDF, SVG, PNG or DXF.',
      ],
    },
    {
      id: 'redline',
      title: 'Red-lining a PDF',
      items: [
        'Open PDF... on the start screen opens a PDF in a new drawing at its printed size. Calibrate scale takes two picks on the page and the distance they really are.',
        'Then mark it up on layer REDLINE, in red: {REVCLOUD}, {TEXT} and {MLEADER} draw over the page, and the card’s Plot... plots the whole page, fitted to the paper, with the markup in red.',
      ],
    },
    {
      id: 'constraints',
      title: 'Parametric constraints',
      items: [
        'Geometric constraints keep objects in relation: {GCHORIZONTAL}, {GCPERPENDICULAR}, {GCPARALLEL}, {GCTANGENT}, {GCCOINCIDENT} and the rest, or {GEOMCONSTRAINT} for any. {AUTOCONSTRAIN} adds them to a sketch at once.',
        'Dimensional constraints fix sizes: {DCLINEAR}, {DCALIGNED}, {DCRADIUS}, {DCDIAMETER} and {DCANGULAR}, or {DIMCONSTRAINT}. Their names (`d1`) can be used in other constraints’ expressions, managed in {PARAMETERS}.',
        '{CONSTRAINTBAR} shows and hides the bars of constraint icons; {DELCONSTRAINT} removes constraints; {CONSTRAINTSETTINGS} sets what shows and what is inferred.',
        'How constrained a sketch is shows on the status bar as DOF, the degrees of freedom left (0: fully constrained), for the objects selected or the whole drawing, and at the foot of {PARAMETERS}; it turns red while a constraint conflicts.',
        'Constraints are saved in the DXF for Triya; AutoCAD keeps them in the file but does not read them.',
      ],
    },
    {
      id: 'compare',
      title: 'Comparing drawings and the library',
      items: [
        '{COMPARE} compares two versions of a drawing: a compare drawing in a new tab shows what was added, removed and changed, each in its own color, with a table of the differences.',
        'The Health palette, on the palette rail, reports what a drawing lacks or holds that Triya keeps as it is: missing fonts, patterns and reference files, and objects of other applications. {PURGE} removes what is not used. Its rail button counts the problems the drawing has, and a drawing that opens with some says so in a notice with Show Health. Fonts drawn by the bundled font made to stand in for them are listed as substituted, which is not a problem.',
        'The {LIBRARY} palette has standard symbols, pipe flanges and GD&T feature control frames to insert, and your own blocks. A frame from the library is a {TOLERANCE} frame: double-click it to edit it.',
      ],
    },
  ],
};

const SETTINGS: ManualTopic = {
  id: 'settings',
  title: 'Settings',
  intro:
    'Triya keeps one set of settings in this browser. Most live in Options, the drafting aids in Drafting Settings, and the rest in system variables, as in AutoCAD.',
  sections: [
    {
      id: 'options',
      title: 'Options',
      intro:
        '{OPTIONS} (`OP`), the title bar’s Settings button or [[Ctrl+K]] “Options” opens the Options dialog, with AutoCAD’s tabs:',
      items: [
        '**Files**: the hatch pattern, font, linetype, layer state and template files you added, and the fonts installed on this device.',
        '**Display**: Color theme (light or dark), Contrast and Motion, each the device’s setting unless chosen; the canvas colors of model space, the paper, the grid and the selection; layout elements; and the fading of locked layers and of in-place edits.',
        '**Open and Save**: drawings save as AutoCAD 2018 DXF; how many recent files the start screen lists.',
        '**Plot and Publish**: your own plot style tables (.ctb and .stb) and when transparency plots.',
        '**System**: Clear all local data, and whether Triya offers to send an error report.',
        '**User Preferences**: your command aliases and shortcut keys (see [Aliases and keys](#settings/customization)), what a right-click on the drawing does (Right-click Customization, SHORTCUTMENU) and how fields show.',
        '**Drafting**: AutoSnap’s marker, size and tooltip, AutoTrack, the aperture size and the object snap options.',
        '**Selection**: the pickbox and grip sizes, the grip colors, the selection modes (PICKFIRST, PICKADD, implied windowing) and the selection preview.',
      ],
    },
    {
      id: 'drafting-settings',
      title: 'Drafting Settings',
      intro: '{DSETTINGS} (`DS`, `SE`) opens Drafting Settings with AutoCAD’s tabs:',
      items: [
        '**Snap and Grid**: snap spacing and type, grid spacing, major lines and style.',
        '**Polar Tracking**: the increment angle, additional angles and how object snap tracking follows them.',
        '**Object Snap**: the running object snaps, Endpoint to Parallel, each with its marker, and Object Snap On ([[F3]]) and Object Snap Tracking On ([[F11]]).',
        '**Dynamic Input**: pointer input, dimension input, the prompts at the cursor and their look.',
        '**Quick Properties** and **Selection Cycling**: when they show and where.',
      ],
    },
    {
      id: 'status-bar',
      title: 'The status bar',
      items: [
        'The drafting aids are buttons, lit while on: SNAP ([[F9]]), GRID ([[F7]]), ORTHO ([[F8]]), POLAR ([[F10]]), OTRACK ([[F11]]), OSNAP ([[F3]]), DYN ([[F12]]), LWT (lineweights), TPY (transparency), QP (Quick Properties) and SC (selection cycling).',
        'OSNAP’s arrow lists the object snap modes to turn on and off one by one.',
        'On the Model tab the annotation scale and its visibility; on a layout MODEL or PAPER, VPMAX, and the scale and padlock of the viewport made current or selected. PREVIEW shows the plot; the last button is Clean Screen.',
        'The coordinates show where the cursor is; [[Ctrl+I]] turns them off and on, and `COORDS` chooses what they show.',
      ],
    },
    {
      id: 'units',
      title: 'Drawing units and scales',
      items: [
        '{UNITS} (`UN`) sets how lengths and angles are shown and typed (decimal, architectural, engineering, fractional; degrees and more), their precision, the angle direction and the units inserted content is scaled from.',
        '{SCALELISTEDIT} edits the list of scales viewports and annotation use.',
        'Linetype scale is {LTSCALE} for the drawing, `CELTSCALE` for new objects; `PSLTSCALE` and `MSLTSCALE` scale linetypes by the viewport and the annotation scale.',
      ],
    },
    {
      id: 'system-variables',
      title: 'System variables',
      intro:
        'System variables hold settings by name, as AutoCAD’s do: type the name at `Command:` or use {SETVAR} (`SETVAR ?` lists them with their values). Those of the drawing (the dimension variables, `CLAYER`, `LTSCALE`) are saved in it; those of the app (`PICKBOX`, `GRIPSIZE`, `COORDS`) are kept in this browser.',
      items: [
        '`OSMODE` the running object snaps, `ORTHOMODE`, `POLARANG` the polar angle, `SNAPUNIT` and `GRIDUNIT` the snap and grid spacing.',
        '`DYNMODE`, `DYNPROMPT` and `DYNPIVIS` Dynamic Input; `AUTOSNAP` and `AUTOSNAPSIZE` AutoSnap; `APERTURE` the snap target size.',
        '`PICKBOX`, `PICKADD`, `PICKAUTO`, `PICKSTYLE` and `SELECTIONPREVIEW` selection; `GRIPSIZE` and `GRIPCOLOR` grips.',
        '`OFFSETDIST`, `TRIMEXTENDMODE`, `EDGEMODE` and `CHAMMODE` the edit commands’ last choices.',
        '`LWDISPLAY` and `TRANSPARENCYDISPLAY` what the drawing shows; `MIRRTEXT` whether {MIRROR} mirrors text.',
        '`DIMSCALE`, `DIMTXT`, `DIMASZ` and the other dimension variables set the current dimension style’s values.',
        '`CTAB` the layout shown, `TILEMODE` model or layout, `CANNOSCALE` the annotation scale, `INSUNITS` the drawing’s units.',
      ],
    },
    {
      id: 'customization',
      title: 'Aliases and keys',
      items: [
        'Edit Aliases (Tools > Customization) holds your own command aliases in AutoCAD’s acad.pgp syntax: `C, *CIRCLE`. They run in place of the default ones.',
        'Keyboard Shortcuts (Tools > Customization) gives any command or action a key of your own, or changes the default ones. The [keyboard card](#keys) shows the defaults.',
        'Both are kept in this browser; Options > System > Clear all local data puts them back.',
      ],
    },
  ],
};

const FILES: ManualTopic = {
  id: 'files',
  title: 'Files and formats',
  intro:
    'Triya opens AutoCAD’s drawing files and saves DXF, which AutoCAD and most CAD programs open. Files are read and written on this device; nothing is uploaded.',
  sections: [
    {
      id: 'opening',
      title: 'Opening',
      items: [
        '**DXF** of any version, from R12 to AutoCAD 2018 and later (AC1032).',
        '**DWG** from R13 to 2018, as well as it can: a DWG is read, not written, so its save is a new .dxf beside it.',
        '**PDF**: Open PDF... on the start screen opens a page to red-line; {PDFATTACH} attaches one to a drawing.',
        'Open with [[Ctrl+O]], Open drawing..., a recent drawing, or by dropping files on the window. In the installed app, .dxf and .dwg files open with Triya from your file manager too.',
        'Several files dropped together open together, and the files a drawing refers to (xrefs, images, PDFs, fonts) are taken from them.',
        'A drawing that is already open is not opened twice: its tab shows instead, so no second copy can save over your changes.',
        'A file that does not open says why in plain words: not a DXF or DWG file, empty, or damaged or incomplete.',
      ],
    },
    {
      id: 'saving',
      title: 'Saving',
      items: [
        '{SAVE} ([[Ctrl+S]]) and {SAVEAS} ([[Ctrl+Shift+S]]) save AutoCAD 2018 DXF (AC1032), whatever the drawing was opened from: AutoCAD 2018 and later, and most CAD programs, open it.',
        'In Chrome and Edge the file is saved in place once you have given Triya the file; in Firefox and Safari each save is a download.',
        'If the browser will not open the Save As dialog or let Triya write to the file, the drawing is downloaded instead, and a note says so: a save is never lost.',
        'A drawing opened from a DWG or an older DXF is saved as a new .dxf; the original is never overwritten. Save As suggests a new name for an older DXF (plant.dxf becomes plant-2018.dxf), and the save says the original was kept.',
        'A binary DXF saved in place is written as an ASCII DXF, and the save says so.',
        'What Triya does not edit is written back as it was read: objects of other applications, their extended data, and the handles AutoCAD uses to link objects. A drawing opened and saved is the same drawing.',
      ],
    },
    {
      id: 'exporting',
      title: 'Plotting and exporting',
      items: [
        '**PDF**: {PLOT} and {EXPORTPDF} a sheet, {PUBLISH} several sheets in one file.',
        '**SVG** and **PNG**: {EXPORT} and {PUBLISH}, a file for each sheet.',
        '**DXF**: {EXPORT}, the same as Save As.',
        '{WBLOCK} writes a block or a selection to a DXF file of its own.',
      ],
    },
    {
      id: 'support-files',
      title: 'Your own files',
      intro:
        'Add your own support files in Options > Files and Options > Plot and Publish, or drop them on the window:',
      items: [
        '**Fonts**: .shx, .ttf, .otf and .ttc, for the text styles that name them. Without them a drawing’s SHX fonts are drawn with Triya’s own stroke fonts.',
        '**Hatch patterns**: .pat files, AutoCAD’s format.',
        '**Linetypes**: .lin files, loaded with {LINETYPE}.',
        '**Plot style tables**: .ctb and .stb files.',
        '**Layer states**: .las files, imported and exported by {LAYERSTATE}.',
        '**Templates**: .dxf drawings to start new ones from, one of them the default for {QNEW}.',
        '**Aliases**: acad.pgp syntax, in Edit Aliases.',
      ],
    },
    {
      id: 'kept-on-this-device',
      title: 'What is kept on this device',
      items: [
        'Autosaves of unsaved work, the recent drawings list with a picture of each, and your settings, aliases and keys.',
        'The support files you add: fonts, hatch patterns, linetypes, plot style tables, layer states, templates and library blocks, and the reference files a drawing was given.',
        'All of it is in this browser’s storage for Triya; Options > System > Clear all local data removes it. See [Privacy](#privacy).',
      ],
    },
  ],
};

const PRIVACY: ManualTopic = {
  id: 'privacy',
  title: 'Privacy',
  intro:
    '**Drawings never leave this device.** Triya has no account, no cookies and no analytics, and it opens, edits, saves and plots your drawings in the browser itself.',
  sections: [
    {
      id: 'network',
      title: 'What goes over the network',
      items: [
        'The app itself, when you first open it, and its updates: the service worker checks for a new version and offers it; it is never loaded behind your back. Installed, Triya works offline.',
        'An error report, only if you choose to send one. When something goes wrong Triya offers a report and shows all of it before you decide: the error and where in the app it happened, your browser and system, the app version and how many objects of each kind the drawing holds. Its text is scrubbed of every name and string the drawing holds, and it never contains the drawing, its file name or paths. Send Report sends it to `report.openengtools.com`, which files it as an issue for the developers; Don’t Send discards it. Options > System turns the offers off.',
        'Links you click (the source code, Open Engineering Tools) open in a tab of their own.',
        'Nothing else: Triya’s tests run the app with the network cut off to keep it so.',
      ],
    },
    {
      id: 'on-this-device',
      title: 'What is kept on this device',
      items: [
        'Your settings, aliases and keys, and the recent drawings list.',
        'Autosaves of unsaved work, offered back when the page closes unexpectedly.',
        'Files you add: fonts, hatch patterns, plot style tables, linetypes, layer states, library blocks, reference files and pasted pictures.',
        'The app’s files, so it opens offline.',
        'They are in this browser’s storage for the app (IndexedDB, the origin-private file system and the offline cache), which no other site can read. Options > System > Clear all local data removes all of it, and the next visit is a first visit.',
      ],
    },
  ],
};

/** The manual's topics; the command reference, keyboard card and guide are generated beside it. */
export const MANUAL: readonly ManualTopic[] = [
  GETTING_STARTED,
  WORKFLOWS,
  SETTINGS,
  FILES,
  PRIVACY,
];
