# M11-20 retest of the 1.0.0-beta.1 findings

Retest of every finding of the 2026-12-02 testing campaign (register: `/mnt/project-files/testing/report/bug-register.csv`, 82 rows, 79 unique findings) on main 69b2276 (after M11-24 #760 and M11-26 #759), 2026-12-03, `pnpm dev`, Chromium 1366 x 768 (1280 x 720 for I-004), ezdxf 1.4.5 for saved files. Each finding's steps were rerun from a fresh page with the campaign's scripts (`/mnt/project-files/testing/scripts/`) or, where the app had changed under them, a retest script written from the finding's steps (`/mnt/project-files/testing/scripts/retest/`). Evidence: `/mnt/project-files/testing/retest/`.

## Result

| Priority | Findings | Fixed | Still open |
|---|---|---|---|
| P1 | 13 | 13 | 0 |
| P2 | 18 | 18 | 0 |
| P3 | 32 | 32 (H-007 closed under the owner's perf rule) | 0 |
| P4 | 16 | 15 | 1 partly (F-009, carried to M11-29) |

Every P1 and P2 finding is fixed, which is M11's exit criterion. Four findings were closed by changing the documentation to match the app, as the owner decided on 2026-12-02: A-008 (deleting the shown layout shows Model; COMMANDS.md), C-009 (Ctrl+3 and Ctrl+8 left unmapped; PRD FR-C5), I-005 (no workspace or renderer item; PRD FR-U4, customisation menu post-launch as M11-25) and G-007's B16.47 half (post-launch as M11-27).

Carried forward:

- **M11-29** (F-009 leftover, P4): STYLE 50 and HATCH 52 are now written exactly, but a rotated hatch's pattern-definition line angle (53) still has noise (TRIYA_LINES45 at 30° saves 74.99999999999999).
- **H-007** (P3 observation): with 1,011 layers an On toggle takes 253-399 ms from click to button state in the sandbox (was 388-627 ms; 11 layers 59-69 ms). M11-15 made it faster; the rest is closed under the owner's perf rule of 2026-11-30.

New finding from the retest:

- **R-001 → M11-28** (P2: S3 misleading message, O4): five of the six bundled samples open with a Health count and the "This drawing has N health problems" notice that M11-15 added: house-plan, pipe-rack and pressure-vessel "Duplicate objects" (16, 20, 55 overlapping segments), flanged-shaft and shaft-sheet "Duplicate objects" (5) and "Dimension overrides" (4 toleranced dimensions). A new drawing from either template has none.

## Every finding

| ID | Pri | Finding | Fixed by | Retest | What the retest saw |
|---|---|---|---|---|---|
| BUG-001 | P1 | Monochrome and grayscale plot style tables ignored on the Model tab (PDF stays in colour) | M11-01 (#738) | fixed | Model plot of all six samples opens with triya-monochrome.ctb and Plot with plot styles ticked; pipe-rack with monochrome picked writes only G 0 / g 0 (black) |
| A-001 | P1 | Model tab plots with the default page setup come out blank, cut off or 25.4x too small | M11-01 (#738) | fixed | Model default plot: Extents + Fit + centred on all six samples, ink 3.4-10.7 % (was 0 % on three); ANSI 6 x 2 in rectangle at 1:1 plots 152.4 x 50.8 mm on ANSI B |
| A-002 | P1 | A new drawing's Layout1/Layout2 viewport shows a fixed corner of model space, not the drawing | M11-02 (#739) | fixed | New ISO and ANSI drawing: Layout1 viewport fitted to the drawing (screenshot), PDF ink 1.2 % (was 0.09 %) |
| A-003 | P1 | No way to pick a viewport scale from a list; viewport Properties lack scale and display lock | M11-06 (#743) | fixed | shaft-sheet Layout1 status bar shows VPMAX 1:1 scale list; viewport Properties show Standard scale, Custom scale, Display locked |
| A-004 | P3 | Layout "Extents" includes the sheet's overall paper viewport (10 % too big) | M11-02 (#739) | fixed | shaft-sheet Layout1 Extents preview 390 x 277 mm on 420 x 297 (was 462 x 326.7) |
| A-005 | P3 | Three samples' Layout2 are untouched template sheets (one plots almost solid black) | M11-01 (#738) | fixed | Layout2 ink: house-plan 9.7 % (was 88.9 %), pipe-rack 3.8 % (was 0.7 %), pressure-vessel 4.3 % (was 0.19 %) |
| A-006 | P2 | Clicking a sheet's name in PUBLISH excludes it | M11-18 (#752) | fixed | PUBLISH: clicking house-plan-Layout2's name selects the row and keeps it included |
| A-007 | P3 | SETVAR PSLTSCALE has no effect on the layout | M11-18 (#752) | fixed | SETVAR PSLTSCALE 0 then save: Layout1 LAYOUT 70 flag 0 (was 1), $PSLTSCALE 0 |
| A-008 | P4 | Deleting the layout shown goes to Model, not the nearest layout | M11-18 (#752) | fixed (doc) | Deleting the shown layout still shows Model; COMMANDS.md LAYOUT row now documents this (M11-18), so app and doc agree |
| A-009 | P4 | SVG repeats a layer name as two Inkscape layers | M11-18 (#752) | fixed | SVG plot of A-plot-test.dxf: 9 Inkscape layer labels, no duplicates |
| B-001 | P2 | The same file opens twice as two editable tabs; the second save silently throws away the first one's edits | M11-08 (#744) | fixed | Opening pipe-rack.dxf a second time through the same file handle: one tab, notice "pipe-rack.dxf is already open." |
| B-002 | P2 | Pasting between mm and inch drawings rescales geometry silently; dimensions keep their old text, and any edit regenerates them with 2.5-inch text and arrows | M11-08 (#744) | fixed | flanged-shaft pasted into a Triya ANSI drawing: "Scaled by 0.0394 from Millimeters to Inches; dimension style ISO-25 scaled to match."; saved DIMSCALE 0.0394, dimension text agrees with measurement (6,93 for 6.9291), dimensions legible on screen |
| B-003 | P3 | Saving an older-version DXF goes to Save As with the original's own name suggested, so one Enter replaces the original | M11-08 (#744) | fixed | R12 DXF Ctrl+S suggests sample_AC1009_ascii-2018.dxf, notice says the R12 original is kept; original bytes unchanged |
| B-004 | P2 | Every save leaves $EXTMIN/$EXTMAX and $PEXTMIN/$PEXTMAX at the empty-drawing values | M11-03 (#740) | fixed | New drawing LINE + CIRCLE saved: $EXTMIN (0,0,0), $EXTMAX (100,75,0), $PEXTMIN/$PEXTMAX (10,10)-(410,287) |
| B-005 | P3 | Recent drawings opened and closed without an edit or save show a blank picture | M11-08 (#744) | fixed | house-plan and single-line opened and not edited: their recent cards show pictures after relaunch |
| B-006 | P3 | Open failures show parser internals | M11-08 (#744) | fixed | bad-text "is not a DXF or DWG file", empty "is empty: it holds no drawing", truncated DXF/DWG "is damaged or incomplete: it could not be read as a DXF/DWG file" |
| B-007 | P3 | Inserting a unitless drawing never prompts for its units | M11-14 (#750) | fixed | -INSERT unitless: "Drawing "unitless" has no units." then "Specify the units it was drawn in [Inches/Feet/Millimeters/Centimeters/MEters/Unitless] <Millimeters>:" |
| B-008 | P4 | An AC1032 binary DXF is overwritten in place as ASCII without a word | M11-08 (#744) | fixed | Binary AC1032 saved in place now says "Saved sample_AC1032_binary.dxf as an ASCII DXF; it was a binary DXF." |
| B-009 | P4 | Adding several templates at once reports only the last file | M11-08 (#744) | fixed | Adding my-company.dxf with bad-text.dxf lists both: "bad-text.dxf is not a DXF file." and "Added template my-company.dxf (...)" |
| C-001 | P2 | A typed @ point counts from a stale last point after LINE Undo/Close and PLINE Length, arc and Undo | M11-05 (#737) | fixed | All five cases land as expected in the saved DXF: (a) 100,0->110,0 (b) 205,5->206,5 (c) 150,0->150,10 (d) 150,150->140,150 (e) 0,300->0,310 |
| C-002 | P3 | Esc in a transparent real-time 'PAN or 'ZOOM cancels the command it interrupted | M11-13 (#753) | fixed | LINE, 'P or real-time 'Z, Esc: ">>Press ESC or ENTER to exit: *Cancel*" then "Resuming LINE command." |
| C-003 | P3 | Ribbon "Multiple Points" places one point and stops | M11-13 (#753) | fixed | Ribbon Multiple Points: three clicks place three points, prompt stays "Specify a point:" |
| C-004 | P3 | MULTIPLE command is missing | M11-13 (#753) | fixed | MULTIPLE CIRCLE repeats CIRCLE until Esc |
| C-005 | P2 | BOUNDARY (BO) and REGION (REG) are not built though PRD lists them as Must | M11-09 (#745) | fixed | -BOUNDARY inside a rectangle: "BOUNDARY created 1 polyline"; REGION L: "1 Region created", LIST shows REGION |
| C-006 | P2 | Ribbon Arc and Circle drop-downs offer 2 of 11 arc methods and 4 of 6 circle methods | M11-13 (#753) | fixed | Arc drop-down lists all 11 methods, Circle all 6 (Center-Diameter, Tan-Tan-Tan included) |
| C-007 | P3 | AutoCAD hatch pattern names (ANSI31 etc.) are refused with no hint to the Triya equivalent | M11-12 (#749) | fixed | -HATCH P ANSI31 accepted (alias of the matching TRIYA_ pattern, M11-12) and goes on to the scale prompt |
| C-008 | P3 | Ctrl+K palette finds nothing for descriptive or two-word searches | M11-13 (#753) | fixed | Ctrl+K: "zoom extents", "extents" -> Zoom: Extents; "match properties" -> MATCHPROP; "elliptical arc" -> Ellipse: Elliptical Arc; "dim linear" -> DIMLINEAR |
| C-009 | P4 | PRD names Ctrl+3 and Ctrl+8 as shortcuts to match; the app leaves them unmapped | M11-13 (#753) | fixed (doc) | Ctrl+3/Ctrl+8 still unmapped; PRD FR-C5 now says they are left unmapped (owner decision, M11-13), so app and doc agree |
| D-001 | P2 | Grip edit: @x,y typed at the command line counts from LASTPOINT, not the hot grip | M11-05 (#737) | fixed | Hot grip at 100,0, @0,50 typed at the command line: line end goes to 100,50 |
| D-002 | P2 | Parameter edit that changes another parameter via an expression moves the whole constrained shape | M11-10 (#746) | fixed | d2 = d1/2, then d1 150, 200, 100: rectangle grows from 0,0 (0,0-150,75, 0,0-200,100) and returns to 0,0-100,50 exactly |
| D-003 | P2 | No degrees-of-freedom display | M11-10 (#746) | fixed | Status bar shows "DOF 2"; Parameters Manager foot "Drawing: 2 degrees of freedom, 10 constraints" |
| D-004 | P3 | PEDIT Multiple Join with a fuzz distance does not close collinear gaps | M11-10 (#746) | fixed | PEDIT M, Y, J, fuzz 1 on 0,0-10,0 and 10.5,0-20,0: "1 segments added to polyline", one LWPOLYLINE length 20 |
| D-005 | P3 | Flanged-shaft sample: STRETCH lengthening the shaft leaves the section hatch behind | M11-01 (#738) | fixed | flanged-shaft STRETCH C 160,-30 200,30 by 20,0: the section hatch now follows the outline (no unhatched strip); only the multileader is reported as moved |
| D-006 | P4 | Objects on locked layers dropped from ALL/window selection without a note | M11-16 (#754) | fixed | MOVE ALL with a line on a locked layer: "ALL 2 found" / "1 was on a locked layer." |
| D-007 | P3 | Selection echo lines drop the options: "Select object to offset or: 1 found" | M11-13 (#753) | fixed | Echo lines keep the options: "Select object to offset or [Exit/Undo] <Exit>: 1 found", "Select polyline or [Multiple]: 1 found", "Select destination object(s) or [Settings]: 1 found" |
| D-008 | P4 | Ctrl+Shift+A toggles group selection with no feedback | M11-16 (#754) | fixed | Ctrl+Shift+A echoes "<Groups off>" |
| E-001 | P1 | Typed distance on an object snap tracking or Extension path goes the wrong way | M11-05 (#737) | fixed | OTRACK from 100,0 up, typed 40: line to 100,40; Extension of 130,10-190,40, typed 22.3607: line to 210,50 (2/2 runs) |
| E-002 | P3 | EXT and PAR one-shot overrides never give a point | M11-16 (#754) | fixed | PAR override: click on the parallel path accepted (40.16,70.08), typed 22.3607 gives 20,60; EXT override click gives 210,50. The original script reported "Invalid point." only because it then typed a distance with the cursor on the last point |
| E-003 | P3 | Extended intersection (INT/APP with two picks) is missing | M11-16 (#754) | fixed | ID APP and ID INT, pick line 1 then line 2: prompt "and", result X = 110.0000 Y = 0.0000 |
| E-004 | P4 | Properties palette keeps showing a value it refused | M11-16 (#754) | fixed | Properties Radius -5 / 0 / abc refused: field reverts to 20.0000 (2/2 runs) |
| E-005 | P4 | Locked-layer objects silently dropped from ALL | M11-16 (#754) | fixed | MOVE ALL with two circles on a locked layer: "ALL 3 found" / "2 were on a locked layer." (duplicate of D-006) |
| E-006 | P3 | Ellipse Properties cannot be edited beyond the centre | M11-16 (#754) | fixed | Ellipse Properties: Major radius, Minor radius, Start angle, End angle editable; Radius ratio and Area read-only |
| E-007 | P3 | TT temporary track point and EXT along arcs never landed | M11-16 (#754) | fixed | TT prompts "Specify temporary OTRACK point:"; EXT round an arc's circle: tooltip "Extension: 23.5619", click gives 25,80 |
| E-008 | P4 | React duplicate-key error when Quick Properties is on | M11-16 (#754) | fixed | QP on, pick a circle, change its Color, Esc: no console errors (same as I-011) |
| F-001 | P1 | Saved linear dimensions carry a duplicated subclass and lose their rotation for other DXF readers (vertical dims measure 0) | M11-03 (#740) | fixed | flanged-shaft saved unchanged: ezdxf reads all 13 linear dimensions with the original angles and measurements (vertical 120, 45, 40, 32, 27) |
| F-002 | P1 | ARRAY of a dimension, table, center mark or centerline makes the drawing unsaveable | M11-04 (#741) | fixed | ARRAYPOLAR of a center mark and ARRAYRECT of a DIMLINEAR both save; ezdxf audit 0 errors |
| F-003 | P1 | Default templates' dimension header disagrees with the current style: <style overrides> on every new drawing, angular dims in whole degrees | M11-01 (#738) | fixed | New drawing DAN between 0° and 30.96° lines: "Dimension text = 30,96°" |
| F-004 | P2 | DIMSTYLE Tolerances: Method "Deviation" cannot be chosen | M11-11 (#747) | fixed | DIMSTYLE Tolerances: Method Deviation stays selected, Lower value enabled and independent (0.05 / 0) |
| F-005 | P2 | SPELL flags part numbers (M10) by default and suggests "Ten" for "Teh" | M11-11 (#747) | fixed | SPELL skips M10 and stops first on "Teh" with "The" as the first suggestion |
| F-006 | P2 | No ANSI/ISO pattern names (ANSI31 etc.); bundled patterns are TRIYA_* only | M11-12 (#749) | fixed | -HATCH P ANSI31 accepted and saved as pattern ANSI31 (alias of TRIYA_LINES45, packages/hatch/src/aliases.ts) |
| F-007 | P3 | HATCH draW boundary has no Close option | M11-11 (#747) | fixed | -HATCH draW boundary offers [Arc/Close/Length/Undo] after the second point; C closes it |
| F-008 | P3 | DIMORDINATE, DIMARC and DIMJOGGED do not echo "Dimension text ="; DIMANGULAR's history line is cut | M11-11 (#747) | fixed | DIMORDINATE "Dimension text = 60", DIMARC "Dimension text = 62,83", DIMJOGGED "Dimension text = 20"; DIMANGULAR history keeps "<specify vertex>" |
| F-009 | P4 | Angles written to DXF with float noise (oblique 14.999999999999998, hatch 29.999999999999996) | M11-03 (#740) | partly fixed | STYLE oblique 15 and HATCH 52 angle 30 now written exactly; a hatch's pattern-definition line angle (53) still has noise (74.99999999999999 for TRIYA_LINES45 at 30°) -> M11-28 |
| F-010 | P4 | Aligned TEXT keeps the previous height in DXF 40 and LIST | M11-11 (#747) | fixed | Aligned TEXT over 100 units: LIST height 19.2661, DXF 40 = 19.266 |
| G-001 | P1 | An xref's layer can be made current; the drawing then cannot be saved | M11-04 (#741) | fixed | xref-parent with its xrefs: ribbon Layer list offers 0 xref layers; -LAYER S xref-child-tb/TB-FRAME leaves CLAYER "0"; LINE goes on layer 0 and the drawing saves with no alert |
| G-002 | P1 | The Insert dialog offers an xref's blocks (and its anonymous *D blocks); inserting one makes the drawing unsaveable | M11-04 (#741) | fixed | After XATTACH flanged-shaft, the Insert dialog's Name list holds only the host's 2 blocks (was 19 incl. xref and *D blocks) |
| G-003 | P1 | Red-line card's Plot... cuts the marked-up page off | M11-02 (#739) | fixed | Red-line card Plot... with defaults: PDF 420 x 297 shows the whole marked-up page (ink 5.6 %, was 2.9 % and cut off) |
| G-004 | P2 | The Block Editor opens AutoCAD dynamic blocks and its edits never reach their references | M11-14 (#750) | fixed | -BEDIT on a dynamic block: "** An anonymous or dynamic block cannot be edited in place **" |
| G-005 | P3 | INSERT Scale/X preset of 0 prints an internal error | M11-04 (#741) | fixed | -INSERT Scale 0 and X 0: "Value must be nonzero." and the prompt again |
| G-006 | P3 | No way to make a raster image's background transparent | M11-14 (#750) | fixed | TRANSPARENCY command exists ("Select image(s):"); Properties row added by M11-14 |
| G-007 | P2 | Library lacks ASME B16.47 flanges and GD&T feature-control frames | M11-19 (#755) | fixed (scope) | Library search: GD&T -> Feature control frame, Datum feature symbol; ASME B16.47 moved to post-launch M11-27 by owner decision |
| H-001 | P1 | Compare drawing leaves unchanged blocks in their own colours, so they look like changes | M11-07 (#742) | fixed | plan-A vs plan-B compare (1 added, 1 removed, 3 modified, 93 unchanged): doors and windows draw grey, only the changes in colour (2/2 runs) |
| H-002 | P2 | The Health report never appears on open | M11-15 (#748) | fixed | sample_AC1018.dwg opened: Health rail shows "4" with title "Health: 4 problems: Units, Missing fonts, Dimension overrides, References"; a drawing with problems opens with a one-line notice (seen on samples) |
| H-003 | P2 | DASHED, HIDDEN, CENTER are not in the default linetype file, which ignores the drawing's units | M11-12 (#749) | fixed | New ISO drawing: -LINETYPE L DASHED / HIDDEN load from the default triya-drafting-iso.lin |
| H-004 | P3 | Health flags problems on every brand-new drawing | M11-15 (#748) | fixed | New drawing with a DIMLINEAR: Missing fonts (0), Dimension overrides (0); new drawing's Health rail shows no count |
| H-005 | P3 | Layer search ignores wildcards | M11-15 (#748) | fixed | Layer search: H* -> HATCH, HIDDEN; *EN* -> CENTER, DIMENSIONS, HIDDEN; D?MENSIONS -> DIMENSIONS |
| H-006 | P3 | COLOR, -COLOR and CETRANSPARENCY cannot be typed | M11-15 (#748) | fixed | COLOR, COL, -COLOR, CETRANSPARENCY and SETVAR CETRANSPARENCY accepted; only AUDIT is unknown, which COMMANDS.md marks not built (outside the brief) |
| H-007 | P3 | Layer toggles take about half a second with 1,000 layers | M11-15 (#748) | closed (perf rule) | 1,011 layers: 253-399 ms click-to-state per On toggle in the sandbox (was 388-627 ms; 11 layers 59-69 ms). Improved by M11-15; P3 observation closed under the owner's perf rule (2026-11-30) |
| H-008 | P4 | Turning off the current layer in the Layers palette gives no warning | M11-15 (#748) | fixed | Turning off the current layer in the Layers palette opens the warning dialog |
| H-009 | P3 | At 1366 px most Layer columns are off screen and scrolling to them hides the names | M11-15 (#748) | fixed | Status and Name stay frozen at the left when the layer list scrolls right to Description |
| I-001 | P1 | Annotation Scale never shows on the status bar: templates and samples have an empty scale list | M11-01 (#738) | fixed | New drawing status bar "MODEL AV AS 1:1 ▴"; CANNOSCALE typed: Enter new value for CANNOSCALE <"1:1">; samples show AV AS 1:1 too |
| I-002 | P2 | Navigation bar is a permanent text menu over the drawing; ZOOM Extents hides geometry under it | M11-17 (#751) | fixed | Navigation bar is a 34 x 266 px icon strip (1.3 % of the drawing area); after ZOOM E the circle and rectangle corner are clear of it; NAVBAR and NAVBARDISPLAY take ON/OFF |
| I-003 | P3 | High contrast: title-bar, start-screen and Options buttons lose their label on hover | M11-17 (#751) | fixed | High contrast hover on New: light black on rgb(200,200,200), dark white on rgb(74,74,74); labels readable |
| I-004 | P3 | Palette slide-over opened from the rail does not close on Esc | M11-17 (#751) | fixed | 1280 x 720: Layers slide-over opened from the rail closes on Esc (3/3) |
| I-005 | P3 | Status bar lacks the workspace, renderer indicator and customisation menu the specs list | M11-17 (#751) | fixed (doc) | Workspace and renderer items removed from PRD FR-U4 / UI_SPEC (owner decision, M11-17); customisation menu moved to post-launch M11-25 |
| I-006 | P3 | Start screen privacy statement leaves out the error report | M11-17 (#751) | fixed | Start screen: "... makes no network calls except to check for its own updates and, only when you press Send Report, to send an error report." |
| I-007 | P3 | Report issue and source links still name the old repository | M11-17 (#751) | fixed | Report issue -> github.com/shubhs650/triya-cad/issues/new; source -> github.com/shubhs650/triya-cad |
| I-008 | P4 | UCS icon disappears on a white model background | M11-17 (#751) | fixed | White model background: UCS icon draws dark |
| I-009 | P4 | F1 is not context-sensitive in dialogs or for a typed command name | M11-17 (#751) | fixed | F1 in DIMSTYLE opens /help/#commands/DIMSTYLE; F1 with CHAMFER typed opens /help/#commands/CHAMFER |
| I-010 | P4 | Object Grouping's group list is an unnamed tab stop | M11-17 (#751) | fixed | Object Grouping's group list is a table named "Groups" |
| I-011 | P4 | Turning Quick Properties on logs a React duplicate-key error | M11-16 (#754) | fixed | Same as E-008: no console error with QP on, pick, colour edit, Esc |
| I-012 | P4 | The ribbon is 60 Tab stops for a keyboard user | M11-17 (#751) | fixed | Ribbon is 7 Tab stops (roving focus within panels, M11-17), was 60 |
| R-001 | P2 | Five of the six samples open with Health problems (count and notice) | M11-28 | open | house-plan 16, pipe-rack 20, pressure-vessel 55 overlapping segments; flanged-shaft and shaft-sheet 5 overlapping and 4 dimension overrides; single-line and both templates clean |
