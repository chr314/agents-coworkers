/**
 * Requests through pick-one and type-a-line dialogs, for a client that has those and no buttons
 * (OpenCode). Closing any dialog stops there, with nothing sent.
 */
import type { Chat, Done } from './chat.ts';
export type Dialogs = {
    /** undefined when it was closed. */
    select(title: string, options: {
        title: string;
        value: string;
        description?: string;
    }[]): Promise<string | undefined>;
    prompt(title: string, placeholder: string): Promise<string | null | undefined>;
};
/** null when the person closed a dialog. */
export declare function requestDialogs(chat: Chat, ui: Dialogs): Promise<Done | null>;
