#!/usr/bin/env node
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// The CLI runs only when it is the script node was started with.
const bin = createRequire(import.meta.url).resolve('@agents-coworkers/cli/dist/bin.js');
process.argv[1] = bin;
await import(pathToFileURL(bin).href);
