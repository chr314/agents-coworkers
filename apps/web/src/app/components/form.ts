export const firstError = (errors: readonly unknown[]) =>
  (errors.find((e) => typeof e === 'string') as string | undefined) ?? null;

export const required =
  (message: string) =>
  ({ value }: { value: string }) =>
    value.trim() ? undefined : message;

export const USERNAME_HINT = 'One word, and nobody else’s on this server. Colleagues type it to reach you: @ada.';
export const FULL_NAME_HINT = 'Shown over your character. Your first name is best; empty, it is your username.';
