/* The way back in for an Owner (docs/ULM-DESIGN.md §17.3). Placeholder of the shared base; the signatures stay.
   rescueState → what the readiness page asks: is a code printed, when, is the platform's rescue usable. */
export async function rescueState() { return { code: false, code_made_at: null, platform: false }; }
export async function newEmergencyCode() { throw new Error('not built yet'); }
export async function bootRescue() { return { done: false, why: 'not built yet' }; }
