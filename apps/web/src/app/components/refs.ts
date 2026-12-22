import { DEFAULT_RIGS, type PackSummary, type RoomInfo, SHIRT_COLORS } from '@agents-coworkers/protocol';

export interface Choice {
  ref: string;
  label: string;
}

const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
const named = (pack: PackSummary, name: string) =>
  pack.id === 'default' ? capital(name) : `${capital(name)} (${pack.name})`;

export const roomChoices = (packs: readonly PackSummary[], own: readonly RoomInfo[] = []): Choice[] => [
  ...packs.flatMap((p) => p.rooms.map((r) => ({ ref: `${p.id}/${r.id}`, label: named(p, r.name) }))),
  ...own.map((r) => ({ ref: r.ref, label: `${r.name} (yours)` })),
];

export const lineChoices = (
  packs: readonly PackSummary[],
): { id: string; name: string; about: string | null; sets: Choice[] }[] =>
  packs
    .filter((p) => p.lines.length > 0)
    .map((p) => ({
      id: p.id,
      name: p.id === 'default' ? 'The usual' : p.name,
      about: p.id === 'default' ? 'Tired, underpaid and rude about it.' : p.about,
      sets: p.lines.map((l) => ({ ref: `${p.id}/${l.id}`, label: l.name })),
    }));

// Default-pack characters are named bare, as the server and the looks store them.
export function rigChoices(packs: readonly PackSummary[] | undefined): Choice[] {
  if (!packs || packs.length === 0) return DEFAULT_RIGS.map((r) => ({ ref: r, label: capital(r) }));
  return packs.flatMap((p) =>
    p.characters.map((c) => ({ ref: p.id === 'default' ? c : `${p.id}/${c}`, label: named(p, c) })),
  );
}

export const randomColor = (): string => SHIRT_COLORS[Math.floor(Math.random() * SHIRT_COLORS.length)]!;
