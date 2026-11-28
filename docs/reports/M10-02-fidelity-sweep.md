# M10-02 fidelity sweep: T4 on the public corpus

Run on 2026-11-28 at `main` 994e3e8 plus this task's branch (the fix below), 4 cores, Node 22, ezdxf 1.4.5, Chromium 1243. PRD §12 T4: every public corpus file matches its reviewed Triya golden image; 100 % of the private corpus opens; ezdxf audit = 0 errors on all Triya-saved DXF; DXF round-trip structural diff = 0.

| T4 part | Command | Result |
| --- | --- | --- |
| Golden images (DEC-047) | `pnpm test:fidelity` | 133 of 133 specs pass: 124 files (1 unreadable), 328 spaces, 0 failing; per entity type in [`fidelity-latest.md`](fidelity-latest.md) (unchanged by this run) |
| Round-trip structural diff | `pnpm test` (round-trip suite) | 124 files: clean 123, diff 0, read-error 1, write-error 0, reread-error 0; 1,427 unknown objects kept raw, 0 lost or changed; 0 of 46,990 declared handles missing after the save |
| ezdxf audit, the gate (M1-105) | `TRIYA_DXF_AUDIT_DIR=… pnpm test`, `audit.py` | 2,406 saves of 123 corpus files and 69 fixture saves, 0 failures, 2,260 allowed findings (each the source's own, `exceptions.json`, or the verified ezdxf limitation), canary caught |
| ezdxf audit, every save (new) | `pnpm test:dxf-sweep` | 5,180 distinct saves (6,289 made) by 99 testkit suites: 0 new findings; 3,647 the source's own, 1,743 ezdxf limitations or housekeeping (below) |
| Unit suite | `pnpm test` | 827 files, 22,484 tests pass |
| Private corpus | `pnpm test:private` | not run: optional, the owner's to run if they choose (DEC-047); `corpus/private` holds only its README |

The one unreadable file is `ezdxf/integration_tests/recover02.dxf` (acad-ts: "Unexpected token at the beginning of a table: BLOCK_RECORD"), ezdxf's own recover test, tagged `unreadable` in `corpus.json` since M2-49; the corpus suites and the audit leave it out.

## The sweep

The gate audits the saves the corpus suites name (`writeAuditSave`). 49 more testkit suites saved AC1032 DXFs through `saveAc1032Dxf` (PEDIT, TRIM, FILLET, OFFSET, BREAK, the text, table, field, layer-state, dimension-style and multileader-style suites among them) that no audit read. With `TRIYA_DXF_SWEEP_DIR` set, `saveAc1032Dxf` now keeps every save once by the SHA-1 of its bytes, with the tests that made it, and `scripts/dxf-audit/sweep.py` audits them as the gate does (DEC-098).

The first sweep (4,941 distinct saves) found 46 findings of their own, of two kinds:

- **Fixed: an erased block reference's attribute fields were saved with no owner.** ERASE of `uncommon.dxf`'s INSERT `5FA`, whose ATTRIB holds a Date field, left the ATTRIB's FIELDs in the drawing's FIELDLIST, so the save wrote the root `_text` FIELD with owner 0 (ezdxf: "Deleted FIELD with invalid owner handle", code 202; 2 saves, by the core edit commands' and BREAK/EXPLODE suites, both of which erase it). `forgetFields` now takes an INSERT's attributes' fields out with it, as M5-01 did for an erased text's (`packages/io/src/export/fields.ts`; test: `fields-new.test.ts`).
- **Allowed: empty groups.** PEDIT's conversions on `sample_AC1018_ascii.dxf`, `sample_AC1018_binary.dxf`, `sample_base.dwg` (the same drawing) and `groups.dxf` left groups `*A1`, `*A2`, `G1` and `G2` with no members; ezdxf's audit removes an empty group as housekeeping (REMOVE_EMPTY_GROUP, 105). An empty GROUP is valid DXF and AutoCAD keeps a group whose members are all gone (M3-08), so the gate and the sweep allow 105 when the save really holds the group with no members (DEC-098). Why the groups emptied, a converted object leaving its groups, is roadmap M10-12.

Allowed findings in the final sweep, by kind:

| Finding | Count | Why allowed |
| --- | ---: | --- |
| recover 202, XRECORD in an extension dictionary attached to a DICTIONARY | 1,701 | ezdxf limitation, verified in the save (M1-105) |
| recover 12, ACAD_PROXY_OBJECT in the visual style, scale list, detail/section view style and multileader style dictionaries | 3,360 | the source's own: `bin_dxf_r13.dxf`, `bin_dxf_r14.dxf` (`exceptions.json`) |
| recover 103, DIMENSION without its block | 245 | the source's own: `duplicate_handles.dxf` |
| recover 205, invalid lineweight (a LINE, and once the polyline PEDIT made of it) | 42 | the source's own: `valid_lineweights.dxf` |
| recover 105, empty group | 42 | empty GROUP verified in the save (DEC-098) |

What the sweep does not cover: the `packages/io` unit tests' saves of documents they build in code, and the app's own saves in the Playwright suites (both reach the same `saveDxf` as the testkit suites).

## Sweep output

`python3 scripts/dxf-audit/sweep.py test-reports/dxf-sweep --markdown …`, the final run:

5180 distinct saves from 6289 saves in 99 test files; findings: 0 new, 3647 the source's own (exceptions.json), 1743 ezdxf limitations.

No save has a finding of its own.

| Test file | Saves | Distinct | With new findings |
| --- | ---: | ---: | ---: |
| packages/testkit/src/attributes/attdef.test.ts | 1 | 1 | 0 |
| packages/testkit/src/attributes/attredef.test.ts | 1 | 1 | 0 |
| packages/testkit/src/attributes/attribute-fields.test.ts | 1 | 1 | 0 |
| packages/testkit/src/attributes/battman.test.ts | 1 | 1 | 0 |
| packages/testkit/src/attributes/scenario.test.ts | 2 | 2 | 0 |
| packages/testkit/src/dims/dims-commands.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/dims/dims-save-blocks.corpus.test.ts | 1 | 1 | 0 |
| packages/testkit/src/dims/dimstyle-manager.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/dxf-audit/saves.corpus.test.ts | 246 | 147 | 0 |
| packages/testkit/src/export/assoc-arrays.test.ts | 6 | 6 | 0 |
| packages/testkit/src/export/attsync.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/export/block-editor.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/export/blocks-commands.corpus.test.ts | 124 | 123 | 0 |
| packages/testkit/src/export/center-marks.test.ts | 17 | 10 | 0 |
| packages/testkit/src/export/constraints.test.ts | 6 | 2 | 0 |
| packages/testkit/src/export/export-attribute-edit.corpus.test.ts | 26 | 26 | 0 |
| packages/testkit/src/export/export-break.corpus.test.ts | 202 | 202 | 0 |
| packages/testkit/src/export/export-dictionary-variables.corpus.test.ts | 85 | 85 | 0 |
| packages/testkit/src/export/export-edit-commands.corpus.test.ts | 294 | 294 | 0 |
| packages/testkit/src/export/export-fillet.corpus.test.ts | 48 | 48 | 0 |
| packages/testkit/src/export/export-general-properties.corpus.test.ts | 246 | 139 | 0 |
| packages/testkit/src/export/export-hatch-properties.corpus.test.ts | 246 | 139 | 0 |
| packages/testkit/src/export/export-layout-copy.corpus.test.ts | 108 | 105 | 0 |
| packages/testkit/src/export/export-layout-template.corpus.test.ts | 108 | 26 | 0 |
| packages/testkit/src/export/export-markup-commands.corpus.test.ts | 246 | 244 | 0 |
| packages/testkit/src/export/export-mleader-align.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-mleader-commands.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/export/export-mleader-extend.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-mleader-styles-dialog.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-mtext-columns.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-mview.corpus.test.ts | 2 | 2 | 0 |
| packages/testkit/src/export/export-object-grips.corpus.test.ts | 25 | 25 | 0 |
| packages/testkit/src/export/export-offset.corpus.test.ts | 57 | 57 | 0 |
| packages/testkit/src/export/export-page-setups.corpus.test.ts | 216 | 212 | 0 |
| packages/testkit/src/export/export-paper-views.corpus.test.ts | 246 | 139 | 0 |
| packages/testkit/src/export/export-pedit.corpus.test.ts | 104 | 104 | 0 |
| packages/testkit/src/export/export-scale-list.corpus.test.ts | 4 | 3 | 0 |
| packages/testkit/src/export/export-splinedit.corpus.test.ts | 108 | 108 | 0 |
| packages/testkit/src/export/export-text-commands.corpus.test.ts | 120 | 119 | 0 |
| packages/testkit/src/export/export-text-edit.corpus.test.ts | 65 | 65 | 0 |
| packages/testkit/src/export/export-text-styles-dialog.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-tolerance-properties.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-tolerance.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/export/export-trim-edges.corpus.test.ts | 73 | 73 | 0 |
| packages/testkit/src/export/export-trim.corpus.test.ts | 57 | 57 | 0 |
| packages/testkit/src/export/export-turned-viewport.corpus.test.ts | 3 | 3 | 0 |
| packages/testkit/src/export/export-twisted-viewport.corpus.test.ts | 30 | 30 | 0 |
| packages/testkit/src/export/export-view-categories.corpus.test.ts | 246 | 139 | 0 |
| packages/testkit/src/export/export-viewport-override-links.corpus.test.ts | 7 | 6 | 0 |
| packages/testkit/src/export/export-viewport-snap-grid.corpus.test.ts | 30 | 30 | 0 |
| packages/testkit/src/export/export-viewport-view.corpus.test.ts | 31 | 30 | 0 |
| packages/testkit/src/export/export-vpclip.corpus.test.ts | 2 | 2 | 0 |
| packages/testkit/src/export/export-vplayer.corpus.test.ts | 33 | 30 | 0 |
| packages/testkit/src/export/export-vports.corpus.test.ts | 2 | 2 | 0 |
| packages/testkit/src/export/export.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/export/fields-new.test.ts | 15 | 14 | 0 |
| packages/testkit/src/export/fields.test.ts | 2 | 2 | 0 |
| packages/testkit/src/export/find-replace.test.ts | 1 | 1 | 0 |
| packages/testkit/src/export/layer-filters.corpus.test.ts | 91 | 89 | 0 |
| packages/testkit/src/export/layer-states.corpus.test.ts | 129 | 127 | 0 |
| packages/testkit/src/export/refedit-scaled.corpus.test.ts | 35 | 35 | 0 |
| packages/testkit/src/export/refedit.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/export/spell-check.test.ts | 1 | 1 | 0 |
| packages/testkit/src/export/table-fields.test.ts | 7 | 6 | 0 |
| packages/testkit/src/export/text-tools.test.ts | 1 | 1 | 0 |
| packages/testkit/src/export/triya-arrays.test.ts | 13 | 11 | 0 |
| packages/testkit/src/export/triya-dims.test.ts | 7 | 5 | 0 |
| packages/testkit/src/export/triya-leader-breaks.test.ts | 6 | 5 | 0 |
| packages/testkit/src/export/view-layer-snapshots.corpus.test.ts | 125 | 124 | 0 |
| packages/testkit/src/hatch/hatch-background-properties.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/hatch/hatch-command.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/layers/layer-cleanup.test.ts | 2 | 2 | 0 |
| packages/testkit/src/layers/linetype-load.test.ts | 1 | 1 | 0 |
| packages/testkit/src/mapping/layer-book-colors.corpus.test.ts | 5 | 5 | 0 |
| packages/testkit/src/plot/vp-plot-style.test.ts | 3 | 2 | 0 |
| packages/testkit/src/raster/image-attach.test.ts | 2 | 2 | 0 |
| packages/testkit/src/raster/image-commands.test.ts | 1 | 1 | 0 |
| packages/testkit/src/tables/table-cells.corpus.test.ts | 25 | 25 | 0 |
| packages/testkit/src/tables/table-command.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/tables/table-content-edit.corpus.test.ts | 3 | 3 | 0 |
| packages/testkit/src/tables/table-content.corpus.test.ts | 2 | 2 | 0 |
| packages/testkit/src/tables/table-paste.corpus.test.ts | 119 | 118 | 0 |
| packages/testkit/src/tables/table-style-manager.corpus.test.ts | 123 | 122 | 0 |
| packages/testkit/src/templates/templates.test.ts | 4 | 4 | 0 |
| packages/testkit/src/underlay/pdf-attach.test.ts | 2 | 2 | 0 |
| packages/testkit/src/underlay/pdf-clip.test.ts | 1 | 1 | 0 |
| packages/testkit/src/underlay/ulayers-save.test.ts | 2 | 2 | 0 |
| packages/testkit/src/xref/layer-reconcile.test.ts | 1 | 1 | 0 |
| packages/testkit/src/xref/refedit-xref.test.ts | 2 | 1 | 0 |
| packages/testkit/src/xref/xbind.test.ts | 2 | 2 | 0 |
| packages/testkit/src/xref/xclip-command.test.ts | 1 | 1 | 0 |
| packages/testkit/src/xref/xclip-copy.test.ts | 1 | 1 | 0 |
| packages/testkit/src/xref/xclip-invert.test.ts | 1 | 1 | 0 |
| packages/testkit/src/xref/xclip-paste.test.ts | 2 | 2 | 0 |
| packages/testkit/src/xref/xref-attach.test.ts | 3 | 2 | 0 |
| packages/testkit/src/xref/xref-bind.test.ts | 6 | 5 | 0 |
| packages/testkit/src/xref/xref-manager.test.ts | 4 | 4 | 0 |
| packages/testkit/src/xref/xref-paste.test.ts | 1 | 1 | 0 |
| packages/testkit/src/xref/xref-path.test.ts | 2 | 2 | 0 |
