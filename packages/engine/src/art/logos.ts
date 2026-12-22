import type { AgentTool } from '@agents-coworkers/protocol';
import { Texture } from 'pixi.js';
import type { Sheet } from './load';

/** The columns of a logos sheet; its rows are the agents. `lit` is white, for tinting. */
export const LOGO_FRAMES = [
  'sticker',
  'lit',
  'think-0',
  'think-1',
  'think-2',
  'think-3',
  'helper-0',
  'helper-1',
] as const;
export type LogoFrame = (typeof LOGO_FRAMES)[number];

/** `other` stands for an agent that is not told, and for one the sheet has no row for. */
export function logoOf(logos: Sheet | null, tool: AgentTool | null, frame: LogoFrame): Texture {
  const found = logos?.textures;
  return found?.[`${tool ?? 'other'}/${frame}`] ?? found?.[`other/${frame}`] ?? Texture.EMPTY;
}
