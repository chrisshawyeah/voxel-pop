// Runs phone-speed.mjs (or phone-profile.mjs with PROFILE=1) against this checkout, served as GitHub Pages serves it.
import { serve } from './serve.mjs';
const { url, close } = await serve();
process.env.URL = url;
await import(process.env.PROFILE ? './phone-profile.mjs' : './phone-speed.mjs');
close();
