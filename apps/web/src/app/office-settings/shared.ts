import { useQueryClient } from '@tanstack/preact-query';
import { explain } from '../../api';
import { toast } from '../../ui';
import { keys } from '../queries';

export function useInvalidate(slug: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: keys.office(slug) });
}

export const onError = (e: unknown) => toast(explain(e));
