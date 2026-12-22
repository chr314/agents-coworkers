import type { LookChoice } from '@agents-coworkers/protocol';
import type { ComponentChildren } from 'preact';
import { CharacterPreview, type PreviewPose } from './character-preview';

/** Somebody on the office floor, with a name tag if they have a name. */
export function Stand({
  look = null,
  color = '#d97757',
  name,
  pose,
}: {
  look?: LookChoice | null;
  color?: string;
  name?: string;
  pose?: PreviewPose;
}) {
  return (
    <div class="stand floor" aria-hidden="true">
      <CharacterPreview look={look} color={color} pose={pose} />
      {name === undefined ? null : (
        <p class="name-tag" style={{ borderTopColor: color }}>
          {name.trim() || 'you'}
        </p>
      )}
    </div>
  );
}

/** A page in two halves: somebody on the office floor, and what the page is about. */
export function Beside({
  pose,
  stand = <Stand pose={pose} />,
  children,
}: {
  pose?: PreviewPose;
  stand?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <div class="beside bleed">
      {stand}
      <div class="beside-body stack">{children}</div>
    </div>
  );
}
