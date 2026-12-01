// AutoCAD's Right-Click Customization dialog (M10-20; AutoCAD 2024 Help, "Right-Click
// Customization Dialog Box", opened by Options > User Preferences > "Right-click
// Customization..."): SHORTCUTMENU as AutoCAD lays it out. Time-sensitive right-click; Default
// Mode and Edit Mode, "Repeat Last Command" or "Shortcut Menu"; Command Mode, "ENTER", "Shortcut
// Menu: always enabled" or "Shortcut Menu: enabled when command options are present". "Apply &
// Close" keeps the value, Cancel leaves it.
import { useId, useState } from 'react';
import { Modal } from './AttributeDialogs';
import {
  SHORTCUTMENU_DEFAULT,
  SHORTCUTMENU_EDIT,
  SHORTCUTMENU_TIMED,
  commandModeOf,
  withBit,
  withCommandMode,
} from './canvas-menus';

function Choice({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  children: string;
}) {
  return (
    <label className="setting-check">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

export function RightClickDialog({
  initial,
  onOk,
  onCancel,
}: {
  initial: number;
  onOk: (value: number) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const id = useId();
  const mode = (bit: number, legend: string, when: string) => (
    <fieldset>
      <legend>{legend}</legend>
      <p className="right-click-when">{when}</p>
      <Choice
        name={`${id}-${bit}`}
        checked={(value & bit) === 0}
        onChange={() => setValue(withBit(value, bit, false))}
      >
        Repeat Last Command
      </Choice>
      <Choice
        name={`${id}-${bit}`}
        checked={(value & bit) !== 0}
        onChange={() => setValue(withBit(value, bit, true))}
      >
        Shortcut Menu
      </Choice>
    </fieldset>
  );
  const command = commandModeOf(value);
  return (
    <Modal
      label="Right-Click Customization"
      className="right-click-customization"
      onOk={() => onOk(value)}
      onCancel={onCancel}
    >
      <label className="setting-check">
        <input
          type="checkbox"
          checked={(value & SHORTCUTMENU_TIMED) !== 0}
          onChange={(e) => setValue(withBit(value, SHORTCUTMENU_TIMED, e.currentTarget.checked))}
        />
        Turn on time-sensitive right-click
      </label>
      <p className="right-click-when">
        Quick click for ENTER; longer click to display the shortcut menu (250 milliseconds).
      </p>
      {mode(SHORTCUTMENU_DEFAULT, 'Default Mode', 'If no objects are selected, right-click means')}
      {mode(
        SHORTCUTMENU_EDIT,
        'Edit Mode',
        'If one or more objects are selected, right-click means',
      )}
      <fieldset>
        <legend>Command Mode</legend>
        <p className="right-click-when">If a command is in progress, right-click means</p>
        <Choice
          name={`${id}-command`}
          checked={command === 'enter'}
          onChange={() => setValue(withCommandMode(value, 'enter'))}
        >
          ENTER
        </Choice>
        <Choice
          name={`${id}-command`}
          checked={command === 'always'}
          onChange={() => setValue(withCommandMode(value, 'always'))}
        >
          Shortcut Menu: always enabled
        </Choice>
        <Choice
          name={`${id}-command`}
          checked={command === 'options'}
          onChange={() => setValue(withCommandMode(value, 'options'))}
        >
          Shortcut Menu: enabled when command options are present
        </Choice>
      </fieldset>
      <div className="cad-dialog-buttons">
        <button type="button" onClick={() => onOk(value)}>
          Apply &amp; Close
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
