// What is inside a film file, in one shape whether the browser read it before the upload (mediainfo.js) or the
// machine after it (ffprobe), and what follows from it: is there Polish, which of two copies is better.

/** @typedef {{ codec: string, channels: number|null, lang: string, title: string, main: boolean }} Track */
/** @typedef {{ lang: string, title: string, codec: string, forced: boolean }} Sub */
/** @typedef {{ width: number|null, height: number|null, res: string, video: string, profile: string, bits: number|null, fps: number|null, hdr: string, dv: number|null, container: string, duration: number|null, bitrate: number|null, audio: Track[], subs: Sub[] }} Facts */

const num = (/** @type {any} */ v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** "2160p" goes by the width too: a wide film of 3840×1600 is 4K. @param {number|null} w @param {number|null} h */
export function resolution(w, h) {
	if (!w || !h) return '';
	const size = Math.max(w, Math.round((h * 16) / 9));
	return size >= 3200 ? '4K' : size >= 2400 ? '1440p' : size >= 1700 ? '1080p' : size >= 1100 ? '720p' : size >= 900 ? '576p' : 'SD';
}

const LANGS = /** @type {Record<string, string>} */ ({ pol: 'pl', polish: 'pl', polski: 'pl', eng: 'en', english: 'en', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr', spa: 'es', ita: 'it', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', rus: 'ru', ukr: 'uk', cze: 'cs', ces: 'cs' });
/** "pol", "pl-PL" and "Polish" are "pl"; nothing and "und" are "". @param {any} v */
export function langOf(v) {
	const s = String(v ?? '').trim().toLowerCase().split(/[-_ ]/)[0];
	return !s || s === 'und' || s === 'mul' || s === 'zxx' ? '' : LANGS[s] ?? s;
}

const CODEC = /** @type {Record<string, string>} */ ({ avc: 'H.264', h264: 'H.264', hevc: 'HEVC', h265: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', 'mpeg-4 visual': 'MPEG-4', mpeg2video: 'MPEG-2', 'mpeg video': 'MPEG-2', 'vc-1': 'VC-1', vc1: 'VC-1', 'ac-3': 'AC3', ac3: 'AC3', 'e-ac-3': 'E-AC3', eac3: 'E-AC3', aac: 'AAC', dts: 'DTS', truehd: 'TrueHD', 'mlp fba': 'TrueHD', flac: 'FLAC', opus: 'Opus', vorbis: 'Vorbis', mp3: 'MP3', 'mpeg audio': 'MP3', subrip: 'SRT', 'utf-8': 'SRT', ass: 'ASS', ssa: 'ASS', hdmv_pgs_subtitle: 'PGS', pgs: 'PGS', dvd_subtitle: 'VobSub', vobsub: 'VobSub', mov_text: 'Tekst MP4', 'timed text': 'Tekst MP4' });
/** The usual name of a codec: "hevc" is "HEVC". @param {any} v */
export const fold = (v) => { const s = String(v ?? '').trim(); return CODEC[s.toLowerCase()] ?? s; };
const codec = fold;
const BOX = (/** @type {any} */ v) => { const s = String(v ?? '').toLowerCase(); return /matroska/.test(s) ? 'MKV' : /webm/.test(s) ? 'WebM' : /mpeg-4|mp4|mov|quicktime/.test(s) ? 'MP4' : /avi/.test(s) ? 'AVI' : /mpeg-?ts|bdav/.test(s) ? 'TS' : String(v ?? '').toUpperCase(); };

/** @param {any} r the result of mediainfo.js (format "object") @returns {Facts|null} */
export function fromMediaInfo(r) {
	const t = /** @type {any[]} */ (r?.media?.track ?? []), g = t.find((x) => x['@type'] === 'General'), v = t.find((x) => x['@type'] === 'Video');
	if (!g || !v) return null;
	const h = `${v.HDR_Format ?? ''} ${v.HDR_Format_Compatibility ?? ''}`, tr = String(v.transfer_characteristics ?? '');
	const w = num(v.Width), hh = num(v.Height);
	return {
		width: w, height: hh, res: resolution(w, hh), video: codec(v.Format), profile: String(v.Format_Profile ?? ''), bits: num(v.BitDepth), fps: num(v.FrameRate),
		hdr: /dolby vision/i.test(h) ? 'Dolby Vision' : /2094|HDR10\+/i.test(h) ? 'HDR10+' : /PQ|2084/i.test(tr) || /2086|HDR10/i.test(h) ? 'HDR10' : /HLG/i.test(tr) ? 'HLG' : '',
		dv: num(/dv\w+\.(\d{2})/i.exec(String(v.HDR_Format_Profile ?? ''))?.[1]),
		container: BOX(g.Format), duration: num(g.Duration), bitrate: num(g.OverallBitRate),
		audio: t.filter((x) => x['@type'] === 'Audio').map((x) => ({ codec: codec(x.Format), channels: num(String(x.Channels ?? '').split(' ')[0]), lang: langOf(x.Language), title: String(x.Title ?? ''), main: x.Default === 'Yes' })),
		subs: t.filter((x) => x['@type'] === 'Text').map((x) => ({ lang: langOf(x.Language), title: String(x.Title ?? ''), codec: codec(x.Format), forced: x.Forced === 'Yes' }))
	};
}

/** @param {any} p the answer of the machine's ffprobe @returns {Facts|null} */
export function fromProbe(p) {
	const s = /** @type {any[]} */ (p?.streams ?? []), v = s.find((x) => x.codec_type === 'video' && !x.disposition?.attached_pic);
	if (!v) return null;
	const side = /** @type {any[]} */ (v.side_data_list ?? []), dv = side.find((x) => x.dv_profile != null), w = num(v.width), h = num(v.height);
	const [a, b] = String(v.avg_frame_rate ?? '').split('/').map(Number);
	const tag = (/** @type {any} */ x, /** @type {string} */ k) => x.tags?.[k] ?? x.tags?.[k.toUpperCase()] ?? '';
	return {
		width: w, height: h, res: resolution(w, h), video: codec(v.codec_name), profile: String(v.profile ?? ''), bits: /10(le|be)$/.test(v.pix_fmt ?? '') ? 10 : /12(le|be)$/.test(v.pix_fmt ?? '') ? 12 : v.pix_fmt ? 8 : null, fps: a && b ? Math.round((a / b) * 1000) / 1000 : null,
		hdr: dv ? 'Dolby Vision' : v.color_transfer === 'smpte2084' ? 'HDR10' : v.color_transfer === 'arib-std-b67' ? 'HLG' : '', dv: num(dv?.dv_profile),
		container: BOX(p.format?.format_name), duration: num(p.format?.duration), bitrate: num(p.format?.bit_rate),
		audio: s.filter((x) => x.codec_type === 'audio').map((x) => ({ codec: codec(x.codec_name), channels: num(x.channels), lang: langOf(tag(x, 'language')), title: String(tag(x, 'title')), main: !!x.disposition?.default })),
		subs: s.filter((x) => x.codec_type === 'subtitle').map((x) => ({ lang: langOf(tag(x, 'language')), title: String(tag(x, 'title')), codec: codec(x.codec_name), forced: !!x.disposition?.forced }))
	};
}

/** "4K · HEVC · HDR10 · AC3 5.1". @param {Facts} f */
export function describe(f) {
	const a = f.audio.find((x) => x.main) ?? f.audio[0], ch = a?.channels ? ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' }[a.channels] ?? `${a.channels} kan.`) : '';
	return [f.res, f.video, f.hdr, a ? `${a.codec}${ch ? ` ${ch}` : ''}` : ''].filter(Boolean).join(' · ');
}

/**
 * Polish in a film. `voice`: how it speaks Polish; "unknown" when there is a Polish track but nothing says whether it
 * is a voice-over or a dubbing. `sure` is false when some track has no language: then nothing can be ruled out.
 * @typedef {{ voice: 'lektor'|'dubbing'|'original'|'unknown'|null, subs: boolean, sure: boolean }} Polish
 * @param {Facts|null} f @param {{ name?: string, files?: string[], original?: string }} [o] name: the file's own, files: subtitle files that go with it, original: the language the film was made in
 * @returns {Polish}
 */
export function polish(f, { name = '', files = [], original = '' } = {}) {
	const says = (/** @type {string} */ s) => (/dub(bing|bed)?(?![a-z])|dubpl|pldub/i.test(s) ? 'dubbing' : /lektor|voice.?over|(?<![a-z])vo(?![a-z])/i.test(s) ? 'lektor' : null);
	const named = says(name.replace(/dubbed/gi, '')), pl = f?.audio.filter((a) => a.lang === 'pl' || /polsk|polish|lektor|dubbing/i.test(a.title)) ?? [];
	const track = pl.map((a) => says(a.title)).find(Boolean) ?? null;
	const claims = !!named || /(?<![\p{L}])(pl|polish|polski)(?![\p{L}])/iu.test(name.replace(/pl[ ._-]?sub\w*|napisy[ ._-]?pl|sub\w*[ ._-]?pl/gi, ''));
	const blank = !f || f.audio.some((a) => !a.lang) || !f.audio.length;
	const voice = original === 'pl' && (pl.length || blank || f?.audio.length === 1) ? 'original' : pl.length ? track ?? named ?? 'unknown' : blank && claims ? named ?? 'unknown' : null;
	const subs = !!f?.subs.some((s) => s.lang === 'pl' || /polsk|polish/i.test(s.title)) || files.some((n) => /(?<![\p{L}])(pl|pol|polish|polski)(?![\p{L}])/iu.test(n)) || /napisy|pl[ ._-]?sub|sub[ ._-]?pl/i.test(name);
	return { voice, subs, sure: !!voice || (!blank && (subs || files.length === 0) && !f?.subs.some((s) => !s.lang)) };
}

/** What to say about it, and whether it deserves attention. @param {Polish} p @returns {{ level: 'ok'|'warn'|'info', text: string }} */
export function polishText(p) {
	const voice = { lektor: 'Polski lektor', dubbing: 'Polski dubbing', original: 'Polski film, oryginalny dźwięk', unknown: 'Polski dźwięk, nie wiadomo, czy lektor, czy dubbing' };
	if (p.voice) return { level: p.voice === 'unknown' ? 'info' : 'ok', text: voice[p.voice] + (p.subs ? ', są też polskie napisy' : '') };
	if (p.subs) return { level: 'ok', text: p.sure ? 'Polskie napisy, bez polskiego dźwięku' : 'Polskie napisy. Języka dźwięku nie zapisano w pliku' };
	return p.sure ? { level: 'warn', text: 'Brak polskiego dźwięku i napisów' } : { level: 'info', text: 'Nie wiadomo, czy jest po polsku: w pliku nie zapisano języka' };
}

const RES = ['', 'SD', '576p', '720p', '1080p', '1440p', '4K'];
const ACTUAL = ['', 'HLG', 'HDR10', 'HDR10+', 'Dolby Vision'];
/**
 * Two copies of one film: what the new one has more and what it has less. Only facts, the choice is the person's.
 * @param {{ facts: Facts|null, polish: Polish, size: number }} mine @param {{ facts: Facts|null, polish: Polish, size: number }} there
 * @returns {{ better: string[], worse: string[], verdict: 'better'|'worse'|'same'|'mixed'|'unknown' }}
 */
export function compareCopies(mine, there) {
	/** @type {string[]} */
	const better = [];
	/** @type {string[]} */
	const worse = [];
	if (!mine.facts || !there.facts) return { better, worse, verdict: 'unknown' };
	const put = (/** @type {number} */ d, /** @type {string} */ up, /** @type {string} */ down) => { if (d > 0) better.push(up); else if (d < 0) worse.push(down); };
	const a = mine.facts, b = there.facts;
	put(RES.indexOf(a.res) - RES.indexOf(b.res), `${a.res} zamiast ${b.res}`, `${a.res} zamiast ${b.res}`);
	put(Math.sign(ACTUAL.indexOf(a.hdr) - ACTUAL.indexOf(b.hdr)), `ma ${a.hdr}`, `nie ma ${b.hdr}`);
	put(Number(!!mine.polish.voice) - Number(!!there.polish.voice), 'ma polski dźwięk', 'nie ma polskiego dźwięku');
	put(Number(mine.polish.subs) - Number(there.polish.subs), 'ma polskie napisy', 'nie ma polskich napisów');
	const ch = (/** @type {Facts} */ f) => Math.max(0, ...f.audio.map((x) => x.channels ?? 0));
	put(Math.sign(ch(a) - ch(b)), 'ma więcej kanałów dźwięku', 'ma mniej kanałów dźwięku');
	return { better, worse, verdict: better.length && worse.length ? 'mixed' : better.length ? 'better' : worse.length ? 'worse' : 'same' };
}

/** The file the machine has against the one that was sent: the same length and the same tracks. @param {Facts} a @param {Facts} b */
export const sameInside = (a, b) => (a.duration == null || b.duration == null || Math.abs(a.duration - b.duration) < 3) && a.audio.length === b.audio.length && a.subs.length === b.subs.length && a.width === b.width && a.height === b.height;
