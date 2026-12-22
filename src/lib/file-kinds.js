// What a file is, judged by its extension: which icon it gets and whether the browser can show it.
/** Only types that cannot run anything in the browser: no SVG, no HTML. */
export const IMAGE = /** @type {Record<string, string>} */ ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' });
export const AUDIO = /** @type {Record<string, string>} */ ({ mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav' });
/** The same list the LisekMovie server scans. */
export const VIDEO = /** @type {Record<string, string>} */ ({ mkv: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', mpg: 'video/mpeg', mpeg: 'video/mpeg', ts: 'video/mp2t', m2ts: 'video/mp2t' });
export const TEXT = new Set(['txt', 'nfo', 'srt', 'vtt', 'ass', 'ssa', 'sub', 'log', 'md', 'json', 'xml', 'cue', 'm3u', 'm3u8']);
export const SUBS = new Set(['srt', 'vtt', 'ass', 'ssa', 'sub']);

export const ext = (/** @type {string} */ name) => /\.([^.]{1,8})$/.exec(name)?.[1].toLowerCase() ?? '';
export const stem = (/** @type {string} */ name) => name.replace(/\.[^.]{1,8}$/, '');

/** @param {string} name @returns {'video'|'image'|'audio'|'text'|'other'} */
export function kindOf(name) {
	const e = ext(name);
	return e in VIDEO ? 'video' : e in IMAGE ? 'image' : e in AUDIO ? 'audio' : TEXT.has(e) ? 'text' : 'other';
}

/**
 * Can a browser play the file as it is? Otherwise the machine converts it while playing.
 * @param {string} name @param {{ codec_type?: string, codec_name?: string, pix_fmt?: string, disposition?: any }[]} streams
 */
export function playsDirectly(name, streams) {
	const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = streams.find((s) => s.codec_type === 'audio');
	if (!v) return false;
	const e = ext(name), vc = v.codec_name ?? '', ac = a?.codec_name;
	if (['mp4', 'm4v', 'mov'].includes(e)) return vc === 'h264' && v.pix_fmt === 'yuv420p' && (!ac || ac === 'aac' || ac === 'mp3');
	if (e === 'webm') return ['vp8', 'vp9', 'av1'].includes(vc) && (!ac || ac === 'opus' || ac === 'vorbis');
	return false;
}

/** Subtitles for the browser's player. @param {string} srt SubRip or WebVTT @param {number} [shift] seconds the film was started from */
export function toVtt(srt, shift = 0) {
	const T = /(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{3})/g;
	const sec = (/** @type {string} */ t) => {
		const m = [...t.matchAll(T)][0];
		return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : 0;
	};
	const out = (/** @type {number} */ s) => new Date(Math.max(0, s) * 1000).toISOString().slice(11, 23);
	const cues = [];
	for (const b of srt.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
		const lines = b.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
		if (i < 0) continue;
		const [from, to] = lines[i].split('-->');
		const a = sec(from) - shift, z = sec(to) - shift;
		const text = lines.slice(i + 1).join('\n').replace(/\{\\[^}]*\}/g, '').trim();
		if (z > 0 && text) cues.push(`${out(a)} --> ${out(z)}\n${text}`);
	}
	return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}
