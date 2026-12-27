<!-- One film or episode in "Dodać pliki?": its name, what is inside, which film it is, and the copy that is there already. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import { STATES, versus } from '#lib/add-plan.js';
	import { describe } from '#lib/media-facts.js';
	import { PICTURES, safeName } from '#lib/media-names.js';
	import Icon from '#lib/components/Icon.svelte';

	/**
	 * chooses: the person may pick the film's number here, outer: the outer folder may be changed, theirs: what is inside the copies in the library, gaps: a sentence about missing episodes
	 * @type {{ row: any, adv: boolean, show: boolean, place: any, looked: any, id: string, verdict: any, mine: any, theirs: Record<string, any>, chooses: boolean, outer: boolean, group: string|undefined,
	 *   subs: string[], pics: any[], gaps: string, touch: () => void, choose: (id: string) => void, setGroup: (g: string) => void, beside: () => void }}
	 */
	let { row = $bindable(), adv, show, place, looked, id, verdict, mine, theirs, chooses, outer, group, subs, pics, gaps, touch, choose, setGroup, beside } = $props();
	const tr = useTr();
	const base = (/** @type {string} */ p) => p.split('/').pop() ?? p;
	const film = $derived(looked?.films.find((/** @type {any} */ f) => f.tag === id));
	const state = $derived(!verdict || verdict.busy ? null : STATES[verdict.state]);
	const copies = $derived((place?.files ?? []).slice(0, 3));
	const poster = (/** @type {any} */ f) => (f?.poster ? `/maszyna/pliki/plakat?p=${encodeURIComponent(f.poster)}` : null);
	const lang = (/** @type {any} */ t) => [t.lang ? t.lang.toUpperCase() : tr('język nieznany'), t.codec, t.title].filter(Boolean).join(' ');
</script>

<li class:off={!row.on}>
	<label class="tick"><input type="checkbox" bind:checked={row.on} onchange={touch} /><span class="sr">{tr(`Wgraj: ${row.nice}`)}</span></label>
	{#if film?.poster}<img class="poster" src={poster(film)} alt="" loading="lazy" width="62" height="93" />{/if}
	<div class="body">
		<span class="head"><span class="from">{row.path}</span>
			<span class="state small lvl-{state?.level ?? 'info'}">{#if state}<Icon name={state.icon} size={14} />{tr(state.text)}{:else}<Icon name="spinner" size={14} class="spin" />{tr('Sprawdzam')}{/if}</span></span>
		<input aria-label={tr(`Nazwa dla ${base(row.path)}`)} bind:value={row.nice} maxlength="180" />
		<span class="small meta">{bytes(row.size)}{#if mine.facts}{' · '}{describe(mine.facts)}{/if}{#if place?.there}{' · '}<b class="warn">{tr('już jest na serwerze')}</b>{:else if place && safeName(row.nice)}{' · '}{tr('folder')} „{place.sub}”{/if}</span>
		{#if verdict}{#each verdict.notes as n}<span class="small note lvl-{n.level}"><Icon name={n.level} size={14} /><span>{tr(n.text)}</span></span>{/each}{/if}
		{#if gaps}<span class="small note lvl-info"><Icon name="tv" size={14} /><span>{tr(gaps)}</span></span>{/if}

		{#if copies.length}
			<div class="copies">
				{#each copies as c (c.path)}
					{@const t = theirs[c.path]}
					{@const v = t === undefined || !mine.facts ? null : versus(mine, { facts: t, name: c.name, size: c.size })}
					<div class="small">
						<b>{tr('W bibliotece:')}</b> <span class="from">{c.name}</span> <span class="meta">{bytes(c.size)}{#if t}{' · '}{describe(t)}{/if}</span>
						{#if v}<span class="meta"><Icon name={v.verdict === 'better' ? 'up' : v.verdict === 'worse' ? 'down' : 'info'} size={14} /><b>{tr(v.text)}.</b>{#if v.better.length}{' '}{tr('Na plus:')} {v.better.map((x) => tr(x)).join(', ')}.{/if}{#if v.worse.length}{' '}{tr('Na minus:')} {v.worse.map((x) => tr(x)).join(', ')}.{/if}</span>
						{:else if t === undefined}<span class="meta mute"><Icon name="spinner" size={14} class="spin" />{tr('Porównuję…')}</span>{/if}
					</div>
				{/each}
				{#if place.there && !show}<div class="row"><button type="button" class:on={!row.on} onclick={() => { row.on = false; touch(); }}>{tr('Pomiń nowy plik')}</button><button type="button" onclick={beside}><Icon name="plus" size={16} />{tr('Dodaj jako drugą wersję')}</button></div>
					<span class="xs mute">{tr('Panel nigdy sam nie zastępuje pliku. Stary możesz później przenieść do kosza.')}</span>
				{:else if place.there}<span class="xs mute">{tr('Panel nigdy sam nie zastępuje pliku. Żeby dać nowy, najpierw przenieś stary do kosza.')}</span>{/if}
			</div>
		{/if}

		{#if outer}
			<label class="small meta outer">{tr(show ? 'Folder serialu:' : 'Folder główny:')}<input value={group ?? place.group} maxlength="180" onchange={(e) => setGroup(e.currentTarget.value.trim())} />
				{#if show && place.known}<Icon name="ok" size={14} />{tr('już jest na serwerze')}{/if}
				{#if place.near && !group}<button type="button" class="ghost" onclick={() => setGroup(place.near ?? '')}>{tr(`Daj do „${place.near}”`)}</button>{/if}</label>
		{/if}
		{#if chooses}
			{#if !looked || looked.busy}<span class="small meta"><Icon name="spinner" size={14} class="spin" />{tr(show ? 'Szukam numeru serialu…' : 'Szukam numeru filmu…')}</span>
			{:else if id && !looked.wrong && !looked.films.length}<span class="small meta"><Icon name="ok" size={14} />{tr(show ? 'Numer serialu:' : 'Numer filmu:')} <span class="from">{id}</span></span>
			{:else if id && !looked.wrong}
				<label class="small meta num"><Icon name="ok" size={14} />{tr(show ? 'Numer serialu:' : 'Numer filmu:')}
					<select value={id} onchange={(e) => choose(e.currentTarget.value)}>
						<option value="">{tr('bez numeru')}</option>
						{#each looked.films as f}<option value={f.tag}>{f.title}{f.year ? ` (${f.year})` : ''} · {show ? f.tag : f.imdb ?? f.tag}</option>{/each}
					</select></label>
				{#if film?.overview && adv}<span class="small mute">{film.runtime ? `${film.runtime} min. ` : ''}{film.overview}</span>{/if}
			{:else if looked.films.length}
				<div class="cards" role="group" aria-label={tr(show ? 'Wybierz, który to serial:' : 'Wybierz, który to film:')}>
					{#each looked.films.slice(0, 6) as f}
						<button type="button" onclick={() => choose(f.tag)}>
							{#if f.poster}<img src={poster(f)} alt="" loading="lazy" width="46" height="69" />{:else}<span class="blank"><Icon name={show ? 'tv' : 'film'} size={18} /></span>{/if}
							<span class="info"><b>{f.title}{f.year ? ` (${f.year})` : ''}</b><span class="xs mute">{[f.runtime ? `${f.runtime} min` : '', show ? f.tag : f.imdb ?? f.tag].filter(Boolean).join(' · ')}</span>{#if f.overview}<span class="xs what">{f.overview}</span>{/if}</span>
						</button>
					{/each}
				</div>
			{:else}<span class="small mute">{tr(show ? 'Możesz dopisać go w folderze serialu, np. [tmdbid-00000] z numerem tego serialu zamiast zer, albo wgrać bez numeru.' : 'Możesz dopisać go do nazwy, np. [imdbid-tt0000000] z numerem tego filmu zamiast zer, albo wgrać bez numeru.')}</span>{/if}
		{/if}
		{#each subs as s}<span class="small meta"><Icon name="text" size={14} />{tr('Napisy trafią obok filmu:')} <span class="from">{s}</span></span>{/each}
		{#each pics as s (s.i)}
			{@const has = place?.names.includes(PICTURES[/** @type {'poster'|'backdrop'|'logo'} */ (s.role)])}
			<label class="small meta"><input type="checkbox" bind:checked={s.on} disabled={has} />{tr(s.role === 'poster' ? 'Plakat:' : s.role === 'logo' ? 'Logo:' : 'Baner:')} <span class="from">{base(s.path)} → {PICTURES[/** @type {'poster'|'backdrop'|'logo'} */ (s.role)]}</span>{#if has}{tr('(już jest w folderze)')}{/if}</label>
		{/each}
		{#if adv && mine.facts}
			<details class="small"><summary>{tr('Ścieżki w pliku')}</summary>
				<ul class="tracks">{#each mine.facts.audio as a}<li><Icon name="sound" size={14} />{lang(a)}{a.channels ? ` · ${a.channels} ${tr('kan.')}` : ''}</li>{/each}{#each mine.facts.subs as x}<li><Icon name="text" size={14} />{lang(x)}{x.forced ? ` · ${tr('wymuszone')}` : ''}</li>{/each}</ul></details>
		{/if}
	</div>
</li>

<style>
	li { display: flex; gap: 12px; padding: 14px 0; border-top: 1px solid var(--line); }
	li.off .body, li.off .poster { opacity: 0.7; }
	.tick { margin: 0; min-width: 32px; min-height: 44px; display: grid; place-items: start center; padding-top: 30px; cursor: pointer; }
	.poster { flex: none; border-radius: 6px; object-fit: cover; margin-top: 22px; background: var(--surface-3); }
	.body { flex: 1; min-width: 0; display: grid; gap: 5px; }
	.body > input { font-weight: 600; }
	.head { display: flex; gap: 10px; justify-content: space-between; align-items: baseline; }
	.from { font: 12px/1.5 var(--mono); color: var(--ink-3); overflow-wrap: anywhere; }
	.state { flex: none; display: inline-flex; gap: 5px; align-items: center; font-weight: 600; color: var(--ci); }
	.meta { color: var(--ink-2); display: flex; flex-wrap: wrap; gap: 4px; align-items: center; overflow-wrap: anywhere; }
	.note { display: flex; gap: 6px; align-items: flex-start; color: var(--ink-2); }
	.note :global(.ico) { flex: none; margin-top: 3px; color: var(--ci); }
	.warn { color: var(--warn-ink); }
	.num select { width: auto; max-width: 100%; margin: 0; }
	label.meta { margin: 0; }
	label.meta input[type=checkbox] { width: auto; margin: 0; }
	.outer input { flex: 1 1 160px; width: auto; margin: 0; font-weight: 400; }
	.copies { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); }
	.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; }
	.cards button { display: flex; gap: 10px; align-items: flex-start; text-align: left; padding: 8px; white-space: normal; height: auto; }
	.cards img, .blank { flex: none; width: 46px; height: 69px; border-radius: 4px; object-fit: cover; background: var(--surface-3); }
	.blank { display: grid; place-items: center; color: var(--ink-3); }
	.info { display: grid; gap: 2px; min-width: 0; }
	.what { font-weight: 400; color: var(--ink-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
	.tracks { list-style: none; margin: 6px 0 0; padding: 0; display: grid; gap: 4px; }
	.tracks li { display: flex; gap: 6px; align-items: center; padding: 0; border: 0; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	@media (max-width: 560px) { li { gap: 8px; } .poster { width: 44px; height: 66px; } .head { flex-direction: column; gap: 2px; } }
</style>
