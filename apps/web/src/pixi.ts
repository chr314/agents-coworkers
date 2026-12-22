// The pages' CSP has no 'unsafe-eval'; this makes Pixi build its shaders and uniforms without eval.
// Every Pixi app is made through this module, so the patch is always in place first.
import 'pixi.js/unsafe-eval';

export { Application } from 'pixi.js';
