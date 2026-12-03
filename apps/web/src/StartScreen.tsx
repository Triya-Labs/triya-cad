// The start screen (UI_SPEC.md §10; M5-10 New/Templates/Open, M2-14/M2-32 Recent drawings, M7-07
// the rest), shown while no drawing is open, as AutoCAD 2024's Start tab is: Start (New drawing
// from the default template, Templates..., Open drawing..., and Open PDF..., which opens a PDF
// in a new drawing to red-line it, redline.ts), Learn (links opening the help's "Coming from
// AutoCAD" guide, keyboard card and pages in the help tab, never a dialog over the start screen
// (M10-17), and the project's pages), Recent drawings with their pictures, Samples (six drawings
// made for Triya, M10-24), and the privacy statement with the version.
import { useEffect, useId, useRef, useState } from 'react';
import { RecentDrawings } from './RecentDrawings';
import type { RecentEntry } from './recent';
import { Icon } from './ribbon/Icon';
import type { IconName } from './ribbon/icons';
import { LEARN_LINKS, SAMPLES, SAMPLES_SOURCE, type Sample } from './start-screen';

export function StartScreen({
  recent,
  onNew,
  onTemplates,
  onOpen,
  onOpenPdf,
  onOpenRecent,
  onSample,
}: {
  recent: readonly RecentEntry[];
  onNew: () => void;
  onTemplates: () => void;
  onOpen: () => void;
  onOpenPdf: (file: File) => void;
  onOpenRecent: (key: string) => void;
  onSample: (sample: Sample) => void;
}) {
  const pdfInput = useRef<HTMLInputElement>(null);
  return (
    <div className="start" data-testid="start">
      <div className="start-page">
        <header className="start-header">
          <h1>Triya CAD</h1>
          <p>
            Start a new drawing, open a DWG or DXF one (or drop it anywhere here), or red-line a
            PDF.
          </p>
        </header>
        <div className="start-columns">
          <nav className="start-side" aria-label="Start">
            <section aria-labelledby="start-get-started">
              <h2 id="start-get-started">Start</h2>
              <ul className="start-actions">
                <Action icon="document_one_page_add" label="New drawing" onClick={onNew} />
                <Action icon="document_multiple" label="Templates…" onClick={onTemplates} />
                <Action icon="document_search" label="Open drawing…" onClick={onOpen} />
                <Action
                  icon="document_pdf"
                  label="Open PDF…"
                  hint="Red-line it in a new drawing"
                  onClick={() => pdfInput.current?.click()}
                />
              </ul>
              <input
                ref={pdfInput}
                type="file"
                accept=".pdf,application/pdf"
                hidden
                aria-label="PDF to open"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (file) onOpenPdf(file);
                }}
              />
            </section>
            <section aria-labelledby="start-learn">
              <h2 id="start-learn">Learn</h2>
              <ul className="start-actions">
                {LEARN_LINKS.map((l) => (
                  <li key={l.href}>
                    <a
                      className="start-action"
                      href={l.href}
                      target={l.target}
                      rel={l.target === '_blank' ? 'noreferrer' : undefined}
                    >
                      <Icon name={l.icon} />
                      <span className="start-action-label">{l.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </nav>
          <div className="start-main">
            <RecentDrawings entries={recent} onOpen={onOpenRecent} />
            <section className="samples" aria-labelledby="start-samples">
              <h2 id="start-samples">Samples</h2>
              <ul>
                {SAMPLES.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      title={`${s.description} ${s.source}`}
                      onClick={() => onSample(s)}
                    >
                      <SamplePicture src={s.picture} />
                      <span className="sample-name">{s.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="start-note">{SAMPLES_SOURCE}.</p>
            </section>
          </div>
        </div>
        <footer className="start-footer">
          <p className="privacy">
            {/* PRD §7: the update check and the error report, sent only on Send Report (I-006). */}
            Drawings never leave this device: Triya works offline and makes no network calls except
            to check for its own updates and, only when you press Send Report, to send an error
            report.
          </p>
          <p className="start-version">
            Triya CAD v{__APP_VERSION__} · MIT licence · an Open Engineering Tools app
          </p>
        </footer>
      </div>
    </div>
  );
}

function Action({
  icon,
  label,
  hint,
  onClick,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  onClick: () => void;
}) {
  const hintId = useId();
  return (
    <li>
      {/* The hint describes the button rather than naming it ("Open PDF…"). */}
      <button
        type="button"
        className="start-action"
        onClick={onClick}
        {...(hint && { 'aria-label': label, 'aria-describedby': hintId })}
      >
        <Icon name={icon} />
        <span className="start-action-label">{label}</span>
        {hint && (
          <span className="start-action-hint" id={hintId}>
            {hint}
          </span>
        )}
      </button>
    </li>
  );
}

/**
 * A sample's picture, its placeholder (the card's empty drawing area, styles.css) shown until the
 * picture is in, so a slow first visit shows six even cards rather than images popping in
 * (M10-24). A picture that fails to load leaves the placeholder.
 */
function SamplePicture({ src }: { src: string }) {
  const [loading, setLoading] = useState(true);
  const img = useRef<HTMLImageElement>(null);
  // A picture the browser already had can be complete before its load event is listened for.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth > 0) setLoading(false);
  }, []);
  return (
    <span className="sample-picture" data-loading={loading ? '' : undefined}>
      <img ref={img} src={src} alt="" draggable={false} onLoad={() => setLoading(false)} />
    </span>
  );
}
