// BOUNDARY's Boundary Creation dialog (M11-09), with AutoCAD 2024's structure and labels
// (AutoCAD 2024 Help, "Boundary Creation Dialog Box"; UI_SPEC.md §7): Pick Points, Island
// detection, Boundary retention (Retain boundaries, always ticked as BOUNDARY keeps what it
// finds; Object type Polyline or Region) and Boundary set (Current viewport, or Existing set
// once New chose objects). Pick Points and New close it for the drawing; OK and Cancel end the
// command. AutoCAD's Help button is left out, as Triya's other dialogs leave it.
import type { BoundarySettings, DialogRequest, PromptAnswer } from '@triya/engine';
import { useState } from 'react';
import { Modal } from './AttributeDialogs';
import { engines } from './engine/registry';

type Request = Extract<DialogRequest, { type: 'boundary' }>;

const answer = (doc: number, a: PromptAnswer) =>
  engines.command(doc, { kind: 'answer', answer: a });

export function BoundaryDialog({ doc, request }: { doc: number; request: Request }) {
  const [s, setS] = useState<BoundarySettings>(request.settings);
  const close = (button: 'ok' | 'pick' | 'new') =>
    void answer(doc, {
      kind: 'dialog',
      action: button === 'ok' ? 'ok' : 'select',
      boundary: { settings: s, button },
    });
  const cancel = () => engines.command(doc, { kind: 'cancel' });
  return (
    <Modal
      label="Boundary Creation"
      className="boundary-dialog"
      onOk={() => close('ok')}
      onCancel={cancel}
    >
      <div className="boundary-dialog-pick">
        <button type="button" onClick={() => close('pick')}>
          Pick Points
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={s.islands}
          onChange={(e) => setS({ ...s, islands: e.target.checked })}
        />
        Island detection
      </label>
      <fieldset>
        <legend>Boundary retention</legend>
        <label>
          <input type="checkbox" checked disabled />
          Retain boundaries
        </label>
        <label>
          Object type:
          <select
            value={s.objectType}
            onChange={(e) => setS({ ...s, objectType: e.target.value as 'polyline' | 'region' })}
          >
            <option value="polyline">Polyline</option>
            <option value="region">Region</option>
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>Boundary set</legend>
        <div className="boundary-dialog-set">
          <select
            aria-label="Boundary set"
            value={s.boundarySet}
            onChange={(e) => setS({ ...s, boundarySet: e.target.value as 'viewport' | 'existing' })}
          >
            <option value="viewport">Current viewport</option>
            {request.existing && <option value="existing">Existing set</option>}
          </select>
          <button type="button" onClick={() => close('new')}>
            New
          </button>
        </div>
      </fieldset>
      <div className="cad-dialog-buttons">
        <button type="button" onClick={() => close('ok')}>
          OK
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
