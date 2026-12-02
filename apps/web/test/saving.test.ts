// M11-15: the drawings being saved, and the wait for a save to end that the health report's
// background checks make (health-state.ts).
import { describe, expect, it } from 'vitest';
import { endSave, startSave, whenNotSaving } from '../src/saving';

describe('saving', () => {
  it('refuses a second save of the same drawing while one runs', () => {
    expect(startSave(1)).toBe(true);
    expect(startSave(1)).toBe(false);
    expect(startSave(2)).toBe(true);
    endSave(1);
    endSave(2);
    expect(startSave(1)).toBe(true);
    endSave(1);
  });

  it('waits for the save of that drawing only', async () => {
    await whenNotSaving(3);
    startSave(3);
    startSave(4);
    let done = false;
    const wait = whenNotSaving(3).then(() => (done = true));
    endSave(4);
    await Promise.resolve();
    expect(done).toBe(false);
    endSave(3);
    await wait;
    expect(done).toBe(true);
  });
});
