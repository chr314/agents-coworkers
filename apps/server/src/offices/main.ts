import type { Ctx } from '../context.ts';
import { sameName } from '../lib/text.ts';
import type { OfficeRow } from './store.ts';

type Parts = Pick<Ctx, 'config' | 'offices' | 'state'>;

/**
 * The office a single-office server shows at `/`; null on an open one. It is known by its id: the
 * office at OFFICE_SLUG may be one that a stranger made while the server was open to everyone.
 */
export function mainOffice({ config, offices, state }: Parts): OfficeRow | null {
  if (config.offices !== 'single') return null;
  const id = state.get('main_office');
  return id === null ? null : offices.byId(id);
}

export const isMain = (parts: Parts, office: OfficeRow): boolean => mainOffice(parts)?.id === office.id;

/** The office that DEMO=<address> has the server keep for a pretend team. */
export function demoOffice({ config, offices, state }: Parts): OfficeRow | null {
  if (typeof config.demo !== 'string') return null;
  const id = state.get('demo_office');
  return id === null ? null : offices.byId(id);
}

/** The address that belongs to the server's own office, whether or not there is one now. */
export const reservedForServer = ({ config }: Pick<Ctx, 'config'>, slug: string): boolean =>
  sameName(slug, config.mainSlug);
