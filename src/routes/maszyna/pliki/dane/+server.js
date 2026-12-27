// What a film on the machine is made of (?p=): resolution, HDR, sound and subtitle tracks. For comparing it with the
// one about to be uploaded. Operator.
import { json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { explainAgent, pathArg } from '#lib/server/host.js';
import { viewable } from '#lib/server/file-view.js';
import { fromProbe } from '#lib/media-facts.js';

export async function GET({ url, locals }) {
	const path = await viewable(url, locals);
	const r = await app().host.call(`fs-probe ${pathArg(path)}`, 40000).catch((e) => ({ ok: false, message: /** @type {Error} */ (e).message }));
	return json(r?.ok ? { size: r.size, facts: fromProbe(r.probe) } : { facts: null, error: explainAgent(r?.message) });
}
