// What is inside a film: the same shape from the browser and from the machine, Polish, comparing two copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCopies, describe, fromMediaInfo, fromProbe, polish, polishText, resolution } from '../src/lib/media-facts.js';

const probe = (/** @type {any[]} */ audio, /** @type {any[]} */ subs = [], /** @type {any} */ v = {}) => fromProbe({ format: { format_name: 'matroska,webm', duration: '7200.5', bit_rate: '9000000' }, streams: [{ codec_type: 'video', codec_name: 'hevc', width: 3840, height: 1600, pix_fmt: 'yuv420p10le', color_transfer: 'smpte2084', avg_frame_rate: '24000/1001', ...v }, ...audio.map((a) => ({ codec_type: 'audio', codec_name: 'eac3', channels: 6, ...a })), ...subs.map((s) => ({ codec_type: 'subtitle', codec_name: 'subrip', ...s }))] });

test('the machine and the browser describe one file alike', () => {
	const a = probe([{ tags: { language: 'pol', title: 'Lektor PL' }, disposition: { default: 1 } }]);
	const b = fromMediaInfo({ media: { track: [{ '@type': 'General', Format: 'Matroska', Duration: 7200.5, OverallBitRate: 9000000 }, { '@type': 'Video', Format: 'HEVC', Width: 3840, Height: 1600, BitDepth: 10, FrameRate: 23.976, transfer_characteristics: 'PQ', HDR_Format: 'SMPTE ST 2086', HDR_Format_Compatibility: 'HDR10' }, { '@type': 'Audio', Format: 'E-AC-3', Channels: 6, Language: 'pl', Title: 'Lektor PL', Default: 'Yes' }] } });
	assert.ok(a && b);
	assert.equal(describe(a), '4K · HEVC · HDR10 · E-AC3 5.1');
	assert.deepEqual({ ...b, profile: '' }, { ...a, profile: '' });
	assert.equal(fromProbe({ streams: [{ codec_type: 'audio' }] }), null);
	assert.deepEqual([resolution(1920, 800), resolution(720, 400), resolution(null, 5)], ['1080p', 'SD', '']);
});

test('lektor, dubbing, subtitles, original or unknown', () => {
	const pl = { tags: { language: 'pol' } }, en = { tags: { language: 'eng' } }, none = {};
	const say = (/** @type {any} */ f, /** @type {any} */ o = {}) => { const p = polish(f, o); return [p.voice, p.subs, p.sure]; };
	assert.deepEqual(say(probe([{ tags: { language: 'pol', title: 'Lektor' } }, en])), ['lektor', false, true]);
	assert.deepEqual(say(probe([en, { tags: { language: 'pl', title: 'Dubbing PL' } }])), ['dubbing', false, true]);
	assert.deepEqual(say(probe([pl, en]), { name: 'Film.2020.PLDUB.mkv' }), ['dubbing', false, true]);
	assert.deepEqual(say(probe([pl, en])), ['unknown', false, true], 'the file does not say which');
	assert.deepEqual(say(probe([pl]), { original: 'pl' }), ['original', false, true]);
	assert.deepEqual(say(probe([en], [pl])), [null, true, true]);
	assert.deepEqual(say(probe([en])), [null, false, true]);
	assert.equal(polishText(polish(probe([en]))).level, 'warn');
	assert.equal(polish(probe([none])).sure, false, 'no language written in the file: nothing can be ruled out');
	assert.match(polishText(polish(probe([none]))).text, /Nie wiadomo/);
	assert.deepEqual(say(probe([en]), { files: ['Film.pl.srt'] })[1], true);
});

test('two copies are compared by facts', () => {
	const f = (/** @type {any} */ v, /** @type {any[]} */ audio) => { const facts = probe(audio, [], v); return { facts, polish: polish(facts), size: 1 }; };
	const uhd = f({}, [{ tags: { language: 'eng' } }]), hd = f({ width: 1920, height: 1080, pix_fmt: 'yuv420p', color_transfer: 'bt709' }, [{ tags: { language: 'pol' } }]);
	const c = compareCopies(uhd, hd);
	assert.equal(c.verdict, 'mixed');
	assert.deepEqual(c.better, ['4K zamiast 1080p', 'ma HDR10']);
	assert.deepEqual(c.worse, ['nie ma polskiego dźwięku']);
	assert.equal(compareCopies(uhd, uhd).verdict, 'same');
	assert.equal(compareCopies(uhd, { ...hd, facts: null }).verdict, 'unknown');
});
