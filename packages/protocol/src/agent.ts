/** How something that a person's coding agent did, over MCP, is signed. */
export const agentOf = (name: string): string => `${name}'s agent`;

/** Who asks, for a request whose replies the agent gets to read: told to people before they answer. */
export const readingAgentOf = (name: string): string => `${agentOf(name)}, which reads the replies,`;
