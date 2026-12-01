// What the start screen offers besides new and recent drawings (M7-07, UI_SPEC.md §10): sample
// drawings made for Triya (M10-24), the "Coming from AutoCAD" guide and the learn links. AutoCAD
// 2024's Start tab ("Start Tab", AutoCAD Help) has Open, New with its templates, Recent Documents
// with thumbnails and a Learning page; Triya's adds Open PDF (redline.ts), its samples, the guide
// and the privacy statement.
//
// Each sample is one of six drawings made for Triya (M10-24, scripts/corpus/samples.py; MIT,
// in the public corpus with round-trip, golden-image and audit coverage), served as a file of
// its own that the app fetches from itself when the sample is opened (the service worker caches
// it on first use or by its warm-up, offline-cache.ts). Each is pictured by its reviewed golden
// image (M1-24) reduced to 320 x 200 (assets/samples, under 40 KB; the testkit's
// samples/thumbnails.test.ts keeps each the golden reduced), so the picture is what opens and
// a cold start screen has it within a second.
import flangedShaft from '../../../corpus/public/self-authored/samples/flanged-shaft.dxf?url';
import housePlan from '../../../corpus/public/self-authored/samples/house-plan.dxf?url';
import pipeRack from '../../../corpus/public/self-authored/samples/pipe-rack.dxf?url';
import pressureVessel from '../../../corpus/public/self-authored/samples/pressure-vessel.dxf?url';
import shaftSheet from '../../../corpus/public/self-authored/samples/shaft-sheet.dxf?url';
import singleLine from '../../../corpus/public/self-authored/samples/single-line.dxf?url';
import flangedShaftPicture from '../../../assets/samples/flanged-shaft.png?url';
import housePlanPicture from '../../../assets/samples/house-plan.png?url';
import pipeRackPicture from '../../../assets/samples/pipe-rack.png?url';
import pressureVesselPicture from '../../../assets/samples/pressure-vessel.png?url';
import shaftSheetPicture from '../../../assets/samples/shaft-sheet.png?url';
import singleLinePicture from '../../../assets/samples/single-line.png?url';
import { HELP_TARGET } from './help/reference';

export interface Sample {
  readonly id: string;
  /** As the start screen names it. */
  readonly name: string;
  /** The file name the drawing opens as. */
  readonly file: string;
  /** What it shows, one sentence. */
  readonly description: string;
  /** Where it comes from, with its licence. */
  readonly source: string;
  /** The drawing, repository-relative (its corpus.json entry). */
  readonly corpus: string;
  /** Its picture, repository-relative. */
  readonly picturePath: string;
  /**
   * The layout it opens on, as AutoCAD opens a drawing saved on a layout tab (TILEMODE 0); model
   * space when absent.
   */
  readonly layout?: string;
  /** The URLs the app serves them at. */
  readonly url: string;
  readonly picture: string;
}

export const SAMPLES_SOURCE = 'Drawn for Triya CAD, MIT licensed';

const sample = (
  id: string,
  name: string,
  description: string,
  url: string,
  picture: string,
  layout?: string,
): Sample => ({
  id,
  name,
  file: `${id}.dxf`,
  description,
  source: SAMPLES_SOURCE,
  corpus: `corpus/public/self-authored/samples/${id}.dxf`,
  picturePath: `assets/samples/${id}.png`,
  ...(layout && { layout }),
  url,
  picture,
});

export const SAMPLES: readonly Sample[] = [
  sample(
    'flanged-shaft',
    'Flanged shaft',
    'A shaft detail in two views: a half section, centre lines, toleranced dimensions and surface texture symbols.',
    flangedShaft,
    flangedShaftPicture,
  ),
  sample(
    'pressure-vessel',
    'Pressure vessel',
    'A horizontal vessel on saddles, with Library flanges and nozzles, a nozzle schedule and leaders.',
    pressureVessel,
    pressureVesselPicture,
  ),
  sample(
    'house-plan',
    'House plan',
    'A small floor plan: walls, door and window blocks, room names, hatched wet areas and running dimensions.',
    housePlan,
    housePlanPicture,
  ),
  sample(
    'pipe-rack',
    'Pipe rack',
    'A pipe rack section: steel on concrete, pipes on a layer per service, line numbers on multileaders.',
    pipeRack,
    pipeRackPicture,
  ),
  sample(
    'single-line',
    'Single-line diagram',
    'An electrical single-line diagram: breakers, a transformer and loads as blocks with attributes on busbars.',
    singleLine,
    singleLinePicture,
  ),
  sample(
    'shaft-sheet',
    'Plotted sheet',
    'The shaft on an A3 layout: two viewports at two scales and the title block filled in.',
    shaftSheet,
    shaftSheetPicture,
    'Layout1',
  ),
];

// The guide is its own module (M10-04) so the help pages show it without the samples.
export {
  GUIDE,
  type GuideCommand,
  type GuideItem,
  type GuideKey,
  type GuideSection,
} from './guide';

export interface LearnLink {
  readonly label: string;
  readonly href: string;
  readonly icon: 'style_guide' | 'keyboard' | 'link';
  /**
   * The help pages open in the one help tab F1 opens (M10-17: a browser tab, never a dialog or a
   * pop-up window over the start screen); other sites in a tab of their own.
   */
  readonly target: typeof HELP_TARGET | '_blank';
}

/**
 * The help pages are the app's own (M10-04), kept offline with it; as AutoCAD's help, they open
 * in the browser.
 */
export const LEARN_LINKS: readonly LearnLink[] = [
  {
    label: 'Coming from AutoCAD',
    href: '/help/#autocad',
    icon: 'style_guide',
    target: HELP_TARGET,
  },
  { label: 'Keyboard card', href: '/help/#keys', icon: 'keyboard', target: HELP_TARGET },
  { label: 'Help', href: '/help/', icon: 'link', target: HELP_TARGET },
  { label: 'Command reference', href: '/help/#commands', icon: 'link', target: HELP_TARGET },
  {
    label: 'Source code and issues',
    href: 'https://github.com/shubhs650/triya-cad-2d',
    icon: 'link',
    target: '_blank',
  },
  {
    label: 'Open Engineering Tools',
    href: 'https://openengtools.com/',
    icon: 'link',
    target: '_blank',
  },
];

/** A sample's bytes, fetched from the app itself (offline from the service worker's cache). */
export async function sampleFile(sample: Sample): Promise<Blob> {
  const r = await fetch(sample.url);
  if (!r.ok) throw new Error(`${sample.file} could not be read (${r.status})`);
  return r.blob();
}
