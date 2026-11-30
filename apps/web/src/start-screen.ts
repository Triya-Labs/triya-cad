// What the start screen offers besides new and recent drawings (M7-07, UI_SPEC.md §10): sample
// drawings from the public corpus, the "Coming from AutoCAD" guide and the learn links. AutoCAD
// 2024's Start tab ("Start Tab", AutoCAD Help) has Open, New with its templates, Recent Documents
// with thumbnails and a Learning page; Triya's adds Open PDF (redline.ts), its samples, the guide
// and the privacy statement.
//
// Each sample is a redistributable corpus drawing (MIT, corpus/README.md), served as a file of
// its own that the app fetches from itself when the sample is opened (the service worker caches
// it on first use or by its warm-up, offline-cache.ts), and pictured by its reviewed golden image
// (M1-24), so the picture is what Triya draws when it opens.
import dimensionInBlock from '../../../corpus/public/third-party/ezdxf/examples_dxf/dimension_in_block.dxf?url';
import dimensionInBlockPicture from '../../../corpus/public/refs/golden/ezdxf/examples_dxf/dimension_in_block.dxf/model.png?url';
import hatches from '../../../corpus/public/third-party/ezdxf/examples_dxf/hatches_2.dxf?url';
import hatchesPicture from '../../../corpus/public/refs/golden/ezdxf/examples_dxf/hatches_2.dxf/model.png?url';
import multileaders from '../../../corpus/public/self-authored/multileaders.dxf?url';
import multileadersPicture from '../../../corpus/public/refs/golden/self-authored/multileaders.dxf/model.png?url';
import textAlignments from '../../../corpus/public/third-party/ezdxf/examples_dxf/text_alignments.dxf?url';
import textAlignmentsPicture from '../../../corpus/public/refs/golden/ezdxf/examples_dxf/text_alignments.dxf/model.png?url';
import viewportOverrides from '../../../corpus/public/self-authored/viewport-overrides.dxf?url';
import viewportOverridesPicture from '../../../corpus/public/refs/golden/self-authored/viewport-overrides.dxf/layout-Layout1.png?url';
import wipeoutDoor from '../../../corpus/public/third-party/ezdxf/examples_dxf/wipeout_door.dxf?url';
import wipeoutDoorPicture from '../../../corpus/public/refs/golden/ezdxf/examples_dxf/wipeout_door.dxf/model.png?url';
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
  /** The URLs the app serves them at. */
  readonly url: string;
  readonly picture: string;
}

const EZDXF = 'ezdxf examples (MIT)';
const TRIYA = 'Triya test drawings (MIT)';

export const SAMPLES: readonly Sample[] = [
  {
    id: 'hatches',
    name: 'Hatches',
    file: 'hatches_2.dxf',
    description: 'Solid and pattern hatches with holes, islands and spline edges.',
    source: EZDXF,
    corpus: 'corpus/public/third-party/ezdxf/examples_dxf/hatches_2.dxf',
    picturePath: 'corpus/public/refs/golden/ezdxf/examples_dxf/hatches_2.dxf/model.png',
    url: hatches,
    picture: hatchesPicture,
  },
  {
    id: 'wipeouts',
    name: 'Blocks and wipeouts',
    file: 'wipeout_door.dxf',
    description: 'A door block whose wipeout masks the wall behind it, inserted and exploded.',
    source: EZDXF,
    corpus: 'corpus/public/third-party/ezdxf/examples_dxf/wipeout_door.dxf',
    picturePath: 'corpus/public/refs/golden/ezdxf/examples_dxf/wipeout_door.dxf/model.png',
    url: wipeoutDoor,
    picture: wipeoutDoorPicture,
  },
  {
    id: 'dimensions',
    name: 'Dimensions',
    file: 'dimension_in_block.dxf',
    description: 'Linear and aligned dimensions, some of them inside blocks.',
    source: EZDXF,
    corpus: 'corpus/public/third-party/ezdxf/examples_dxf/dimension_in_block.dxf',
    picturePath: 'corpus/public/refs/golden/ezdxf/examples_dxf/dimension_in_block.dxf/model.png',
    url: dimensionInBlock,
    picture: dimensionInBlockPicture,
  },
  {
    id: 'text',
    name: 'Text alignments',
    file: 'text_alignments.dxf',
    description: 'Single-line text in every justification, fitted and aligned.',
    source: EZDXF,
    corpus: 'corpus/public/third-party/ezdxf/examples_dxf/text_alignments.dxf',
    picturePath: 'corpus/public/refs/golden/ezdxf/examples_dxf/text_alignments.dxf/model.png',
    url: textAlignments,
    picture: textAlignmentsPicture,
  },
  {
    id: 'multileaders',
    name: 'Multileaders',
    file: 'multileaders.dxf',
    description: 'Multileaders with blocks, attributes and leader line overrides.',
    source: TRIYA,
    corpus: 'corpus/public/self-authored/multileaders.dxf',
    picturePath: 'corpus/public/refs/golden/self-authored/multileaders.dxf/model.png',
    url: multileaders,
    picture: multileadersPicture,
  },
  {
    id: 'viewports',
    name: 'Layout viewports',
    file: 'viewport-overrides.dxf',
    description: 'A layout with clipped viewports, each with its own layer overrides.',
    source: TRIYA,
    corpus: 'corpus/public/self-authored/viewport-overrides.dxf',
    picturePath:
      'corpus/public/refs/golden/self-authored/viewport-overrides.dxf/layout-Layout1.png',
    url: viewportOverrides,
    picture: viewportOverridesPicture,
  },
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
