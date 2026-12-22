export declare const cleanText: (text: string) => string;
/** The JSON a server answered with, every string in it safe to print. */
export declare const readAnswer: (text: string) => unknown;
/**
 * A redirect is an answer, never followed: the token would not go along, but the request would, to
 * whatever address the server names, such as one inside this person's own network.
 */
export declare const NO_REDIRECT: {
    readonly redirect: 'manual';
};
export declare const isRedirect: (status: number) => boolean;
/** The sign-in link on the server this person connected to: only its code is taken from the answer. */
export declare function signInLink(server: string, answered: unknown): string | null;
/** Whether what is sent there, the token first of all, can be read on the way. */
export declare function isPlainHttp(server: string): boolean;
