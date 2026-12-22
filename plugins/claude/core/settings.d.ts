export type Settings = {
    url: string;
    token: string;
    shareTool: boolean;
};
export type Env = Readonly<Record<string, string | undefined>>;
export declare function configDir(env?: Env, platform?: string, home?: string): string;
export declare const configFile: (env?: Env, platform?: string, home?: string) => string;
/**
 * What `connect --mcp` saves: a token for the server's MCP address, and the agents that may use it.
 * `reads`: they may read replies too, which the server decides by the token; here it is a note of that.
 */
export type Mcp = {
    token: string;
    agents: string[];
    reads?: boolean;
};
export declare const mcpUrl: (server: string) => string;
/** Only from the file: `connect --mcp` is the one way to switch this on. */
export declare function loadMcp(env?: Env): (Omit<Mcp, 'reads'> & {
    url: string;
}) | null;
export declare function loadSettings(env?: Env): Settings;
