// The core describes the little of OpenCode it uses by hand, as it has no dependencies. This checks
// that OpenCode's own plugin types still fit that description. Only `tsc` reads this file.
import type { Plugin } from '@opencode/plugin';
import { opencode } from './core/adapters/opencode.js';

opencode satisfies Plugin.Plugin;
