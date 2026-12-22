#!/usr/bin/env node
export declare function parseArgs(args: string[]): {
    tool: string | undefined;
    hook: string | null;
    dryRun: boolean;
};
