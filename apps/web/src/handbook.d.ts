/** Made from docs/*.md at build time by ../handbook.ts. */
declare module 'virtual:handbook' {
  export const groups: import('../handbook').DocGroup[];
  export const articles: Record<string, () => Promise<{ default: import('../handbook').Article }>>;
}
