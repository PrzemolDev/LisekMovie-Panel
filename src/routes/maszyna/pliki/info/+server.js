// What is inside a film: length, picture, sound, and whether the browser can play it as it is.
// ?t=SECONDS: where a film played from that moment really starts. Operator.
import { json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { explainAgent, pathArg } from '#lib/server/host.js';
import { viewable } from '#lib/server/file-view.js';
import { playsDirectly } from '#lib/file-kinds.js';

export async function GET({ url, locals }) {
	const path = await viewable(url, locals);
	const { host, db } = app();
	if (url.searchParams.has('t')) {
		const t = Math.max(0, Math.min(999999, Math.floor(Number(url.searchParams.get('t')) || 0)));
		const s = await host.call(`fs-seek ${pathArg(path)} ${t}`, 40000).catch(() => null);
		return json({ start: s?.ok ? Number(s.start) : t });
	}
	const r = await host.call(`fs-probe ${pathArg(path)}`, 40000).catch((e) => ({ ok: false, message: /** @type {Error} */ (e).message }));
	if (!r?.ok) return json({ error: explainAgent(r?.message) });
	audit(db, locals.user?.name ?? '?', 'Podgląd filmu', path, 'ok');
	const s = /** @type {any[]} */ (r.probe?.streams ?? []);
	const v = s.find((x) => x.codec_type === 'video' && !x.disposition?.attached_pic), a = s.find((x) => x.codec_type === 'audio');
	return json({
		size: r.size,
		duration: Number(r.probe?.format?.duration) || null,
		direct: playsDirectly(path, s),
		heavy: !(v?.codec_name === 'h264' && v?.pix_fmt === 'yuv420p'),
		video: v ? `${v.width}×${v.height} ${String(v.codec_name).toUpperCase()}` : null,
		audio: a ? String(a.codec_name).toUpperCase() : null
	});
}
