/* Access → Ready to switch on (docs/ULM-DESIGN.md §17). Placeholder of the shared base. `ctx` is the Access page's. */
import { el } from './ui.js';
export async function goLiveTab(host) { host.append(el('p', 'acx-p', 'This page is being built.')); }
