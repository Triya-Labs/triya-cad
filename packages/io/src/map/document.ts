// A whole drawing as a Triya document (M1-22): header, tables, every block definition with its
// base point and dynamic-block links (`mapBlock`), the mapped entities in block order, the
// SORTENTSTABLEs, the image definitions and settings (M1-19), the groups (M1-75 part 23), the XCLIP filters (M1-103), what makes blocks dynamic as group codes (M2-32 part 4), the associative arrays (M3-11) and center marks (M4-08) and geometric constraints (M9-04) Triya made, the layer states (M5-07), the DGN linestyle components (M5-09 part 5), the scale list (M6-02 part 21) and the layouts with their page setups (M1-18), which is what the app builds
// its engine and renderer from. The objects Triya keeps without mapping are listed by handle
// only (`passthrough`, M1-05), so the engine never allocates one of their handles again.
import type { CadDocument } from '@node-projects/acad-ts';
import {
  DocumentModel,
  SpatialIndex,
  toleranceFromExtents,
  type Box,
  type DocumentInit,
  type DocumentInitRest,
  type DocumentPart,
  type Handle,
  type HeaderValue,
} from '@triya/engine';
import { mapBlock } from './blocks';
import { mapCodedObjects } from './coded';
import { PassthroughStore } from '../export/passthrough';
import { purgePinned } from '../export/purge';
import { drawingFacts, type DrawingFacts } from '../health/facts';
import { mapEntities, type UnmappedEntity } from './entities';
import { mapGroups } from './groups';
import { mapDimAssocs } from './dim-assoc';
import { mapHeader } from './header';
import { mapImageObjects } from './images';
import { mapLayouts, mapPageSetups } from './layouts';
import { mapScales } from './scales';
import { mapSortEnts } from './sortents';
import { mapTables } from './tables';
import { mapSpatialFilters } from './xclip';
import { mapTriyaArrays } from './triya-array';
import { mapTriyaDims } from './triya-dims';
import { mapTriyaCenterMarks } from './triya-centermarks';
import { mapTriyaConstraints } from './triya-constraints';
import { mapLayerFilters } from './layer-filters';
import { mapLayerStates } from './layer-states';
import { mapDgnLinestyles } from './dgn-linestyles';

export function documentInit(doc: CadDocument): DocumentInit {
  return mapDocument(doc).init;
}

/**
 * How many entities a part of the document holds (`openDocumentModel`'s `part`, M10-01 part
 * 2c): the render worker makes each part's entities while this worker copies it the next.
 */
export const DOCUMENT_PART_ENTITIES = 10_000;

function mapDocument(
  doc: CadDocument,
  part?: (p: DocumentPart) => void,
  partEntities = DOCUMENT_PART_ENTITIES,
): { init: DocumentInit; unmapped: UnmappedEntity[] } {
  const { header, meta, handSeed } = mapHeader(doc);
  // What the entities are drawn in goes first, so the render worker can make them as they come.
  const tables = mapTables(doc);
  const blocks = [...(doc.blockRecords ?? [])].map(mapBlock);
  const layouts = mapLayouts(doc);
  part?.({ head: { meta, handSeed, header, tables, blocks, layouts } });
  const { entities, unmapped } = mapEntities(
    doc,
    part && { size: partEntities, take: (entities) => part({ entities }) },
  );
  const objects = [
    ...mapSortEnts(doc),
    ...mapImageObjects(doc),
    ...mapGroups(doc),
    ...mapDimAssocs(doc),
    ...mapSpatialFilters(doc),
    ...mapPageSetups(doc),
    ...mapScales(doc),
    ...mapCodedObjects(doc),
    ...mapTriyaArrays(doc),
    ...mapTriyaDims(doc),
    ...mapTriyaCenterMarks(doc),
    ...mapTriyaConstraints(doc),
    ...mapLayerStates(doc),
    ...mapLayerFilters(doc),
    ...mapDgnLinestyles(doc),
  ];
  const init: DocumentInit = {
    meta,
    handSeed,
    header,
    tables,
    blocks,
    objects,
    layouts,
    entities,
  };
  // The layers the unmapped objects are on, which no layer edit may take away (M5-06 part 2).
  const passthroughLayers = [...new Set(unmapped.flatMap((u) => (u.layer ? [u.layer] : [])))];
  // And their linetypes, which the Linetype Manager may not delete (M5-08).
  const passthroughLinetypes = [
    ...new Set(unmapped.flatMap((u) => (u.linetype ? [u.linetype] : []))),
  ];
  const rest: DocumentInitRest = {
    objects,
    passthrough: PassthroughStore.of(doc, init).handles,
    passthroughLayers,
    ...(passthroughLinetypes.length > 0 ? { passthroughLinetypes } : {}),
    // What PURGE may never take (M5-09).
    purgePinned: purgePinned(doc, init),
  };
  part?.({ rest });
  return { init: { ...init, ...rest }, unmapped };
}

/** What opening a drawing hands the app, besides the document itself. */
export interface OpenedDocument {
  readonly init: DocumentInit;
  /** The `*Model_Space` block record, which the Model tab shows. */
  readonly modelSpace: Handle | undefined;
  /**
   * Zoom Extents per space, keyed by block record: model space and each layout's paper space.
   * A space whose contents have no known extent has no entry.
   */
  readonly extents: Readonly<Record<Handle, Box>>;
  /** What the drawing health report needs from the file (M1-25). */
  readonly facts: DrawingFacts;
}

const point = (v: HeaderValue | undefined): { x: number; y: number } | undefined =>
  typeof v === 'object' ? v : undefined;

export function openDocument(doc: CadDocument): OpenedDocument {
  return openDocumentModel(doc).opened;
}

/**
 * `openDocument`, with the engine's document it measured the extents on: a fresh one, which a
 * save may replay the session onto (`KeptDrawing`, M10-01 part 2).
 */
export function openDocumentModel(
  doc: CadDocument,
  /**
   * Handed the document in parts as it is mapped (`DocumentPart`), before its model is made and
   * its extents measured: the drawing's render worker needs nothing more (M10-01 part 2b), and
   * makes each part's entities while the rest is mapped and sent (part 2c).
   */
  part?: (p: DocumentPart) => void,
  /** How many entities a part holds. */
  partEntities = DOCUMENT_PART_ENTITIES,
): {
  opened: OpenedDocument;
  model: DocumentModel;
} {
  const mapped = mapOpened(doc, part, partEntities);
  const { model, extents } = measureOpened(mapped);
  return { opened: { ...mapped, extents }, model };
}

/** What `openDocumentModel` opens before it makes the model and measures the extents. */
export type MappedDocument = Omit<OpenedDocument, 'extents'>;

/** The drawing mapped, its parts handed to `part` as they are (`openDocumentModel`). */
export function mapOpened(
  doc: CadDocument,
  part?: (p: DocumentPart) => void,
  partEntities = DOCUMENT_PART_ENTITIES,
): MappedDocument {
  const { init, unmapped } = mapDocument(doc, part, partEntities);
  const modelSpace = init.blocks?.find((b) => b.name.toUpperCase() === '*MODEL_SPACE')?.handle;
  return { init, modelSpace, facts: drawingFacts(doc, init, unmapped) };
}

/** The engine's document of what `mapOpened` mapped, and each space's extents measured on it. */
export function measureOpened(mapped: MappedDocument): {
  model: DocumentModel;
  extents: Record<Handle, Box>;
} {
  const model = DocumentModel.create(mapped.init);
  return { model, extents: spaceExtents(model, mapped.modelSpace) };
}

/**
 * The union of what each space draws whose extent the engine knows. AutoCAD's extents leave
 * out XLINE and RAY; this worker has no fonts, so text has no extent here and a model space
 * of text alone falls back to the header's `$EXTMIN`/`$EXTMAX`. The app measures again with
 * text once its renderer has loaded the fonts (`RendererHost.extents`, M1-35 part 2).
 */
function spaceExtents(model: DocumentModel, modelSpace: Handle | undefined): Record<Handle, Box> {
  const header = model.header;
  const min = point(header.get('$EXTMIN'));
  const max = point(header.get('$EXTMAX'));
  const tol = toleranceFromExtents(min ?? { x: 1, y: 1 }, max ?? { x: 0, y: 0 });
  const index = SpatialIndex.build(model, { tol });
  const out: Record<Handle, Box> = {};
  const spaces = new Set(model.layouts.map((l) => l.blockRecord));
  if (modelSpace !== undefined) spaces.add(modelSpace);
  for (const block of spaces) {
    const box = index.drawnExtents(block);
    if (box) out[block] = box;
  }
  if (
    modelSpace !== undefined &&
    !out[modelSpace] &&
    min &&
    max &&
    min.x <= max.x &&
    min.y <= max.y
  ) {
    out[modelSpace] = { minX: min.x, minY: min.y, maxX: max.x, maxY: max.y };
  }
  return out;
}
