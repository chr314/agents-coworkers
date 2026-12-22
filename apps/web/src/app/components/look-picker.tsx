import { ACCESSORIES, type Accessory, LOOK_RANGE, type LookChoice } from '@agents-coworkers/protocol';
import { usePacks } from '../queries';
import { rigChoices } from './refs';

const START: LookChoice = { rig: 'human', skin: 0, hair: 0, hairStyle: 0, accessory: 'none' };

const ACCESSORY_NAMES: Record<Accessory, string> = {
  none: 'Nothing',
  glasses: 'Glasses',
  cap: 'Cap',
  headphones: 'Headphones',
};

function Step(props: { label: string; value: number; count: number; onChange: (n: number) => void }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      <input
        type="range"
        min={0}
        max={props.count - 1}
        step={1}
        value={props.value}
        onInput={(e) => props.onChange(Number(e.currentTarget.value))}
      />
    </label>
  );
}

/** A person's look, or null to let the office pick one from their name. */
export function LookPicker({
  value,
  onChange,
}: {
  value: LookChoice | null;
  onChange: (look: LookChoice | null) => void;
}) {
  const rigs = rigChoices(usePacks().data);
  const look = value ?? START;
  const set = (patch: Partial<LookChoice>) => onChange({ ...look, ...patch });

  return (
    <fieldset class="look stack">
      <legend>Look</legend>
      <label class="row">
        <input
          type="checkbox"
          checked={value !== null}
          onChange={(e) => onChange(e.currentTarget.checked ? look : null)}
        />
        <span>Pick my own look</span>
      </label>
      {value === null ? (
        <p class="muted">The office picks one for you, and does not care what you think of it.</p>
      ) : (
        <div class="pairs">
          <label class="field">
            <span>Body</span>
            <select value={look.rig} onChange={(e) => set({ rig: e.currentTarget.value })}>
              {rigs.map((r) => (
                <option key={r.ref} value={r.ref}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <Step label="Skin" value={look.skin} count={LOOK_RANGE.skin} onChange={(skin) => set({ skin })} />
          <Step label="Hair colour" value={look.hair} count={LOOK_RANGE.hair} onChange={(hair) => set({ hair })} />
          <Step
            label="Hair style"
            value={look.hairStyle}
            count={LOOK_RANGE.hairStyle}
            onChange={(hairStyle) => set({ hairStyle })}
          />
          <label class="field">
            <span>Wearing</span>
            <select value={look.accessory} onChange={(e) => set({ accessory: e.currentTarget.value as Accessory })}>
              {ACCESSORIES.map((a) => (
                <option key={a} value={a}>
                  {ACCESSORY_NAMES[a]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </fieldset>
  );
}
