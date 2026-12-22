/**
 * What Codex runs to sign in to the office's MCP address (`http_headers_helper`), so the token stays
 * in the settings file and out of Codex's own: `node mcp-headers.js <folder of the settings file>`.
 */
import { loadMcp } from './settings.ts';

const token = loadMcp({ ...process.env, AGENTS_COWORKERS_CONFIG_DIR: process.argv[2] })?.token;
console.log(JSON.stringify(token ? { Authorization: `Bearer ${token}` } : {}));
