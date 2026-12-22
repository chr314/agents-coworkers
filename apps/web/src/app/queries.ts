import { useQuery } from '@tanstack/preact-query';
import { ApiError, api } from '../api';

export const keys = {
  server: ['server'] as const,
  me: ['me'] as const,
  tokens: ['me', 'tokens'] as const,
  packs: ['packs'] as const,
  art: ['art'] as const,
  office: (slug: string) => ['office', slug] as const,
  manage: (slug: string) => ['office', slug, 'manage'] as const,
  rooms: (slug: string) => ['office', slug, 'rooms'] as const,
  assets: (slug: string) => ['office', slug, 'assets'] as const,
};

export const useServer = () => useQuery({ queryKey: keys.server, queryFn: api.server, staleTime: 60_000 });

export const useMe = () =>
  useQuery({
    queryKey: keys.me,
    queryFn: () => api.me().catch((e) => (e instanceof ApiError && e.status === 401 ? null : Promise.reject(e))),
  });

export const usePacks = () => useQuery({ queryKey: keys.packs, queryFn: api.packs, staleTime: 5 * 60_000 });

/**
 * Loaded once and kept: the office, the room editor and the look preview share it, so moving between
 * them draws at once. Imported lazily to keep Pixi out of the pages that draw nothing.
 */
export const useArt = () =>
  useQuery({
    queryKey: keys.art,
    queryFn: () => import('../display/load').then((m) => m.loadAllArt()),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
