// Playwright for the browser checks, from one place: the repo's own node_modules (npm i --no-save
// playwright), else from ~/code (designjourneys has one). When none is there it says so, instead of
// each check failing later on a missing chromium.
//   import { chromium } from './playwright.mjs';
import { createRequire } from 'node:module';

const req = from => { try { return createRequire(from)('playwright'); } catch { return null; } };
const found = req(new URL('../package.json', import.meta.url)) || req(process.env.HOME + '/code/package.json') || req(process.env.HOME + '/code/designjourneys/package.json');
if (!found) throw new Error('Playwright is missing: install it in this repo (npm i --no-save playwright) or in ~/code or ~/code/designjourneys');
export const { chromium } = found;
