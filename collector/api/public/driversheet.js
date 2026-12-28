/* ADD DRIVERS (RUN, docs/RUN-PLAN.md). Placeholder of the shared base: the part that owns this page replaces the whole file. */
import { note } from './ui.js';
export async function renderDriverSheet(root) { root.innerHTML = ''; root.append(note('This page is being built.')); }
