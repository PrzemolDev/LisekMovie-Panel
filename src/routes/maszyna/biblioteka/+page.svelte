<!-- The library as a whole, in four views: problems, the same film twice, space, devices. The panel shows and advises;
     it never removes or renames a film here. -->
<script>
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { bytes, plural } from '#lib/format.js';
	import { PLAYERS, WAYS } from '#lib/library.js';
	import { later } from '#lib/later.svelte.js';
	import { roleBlock } from '#lib/roles.js';
	import { toast } from '#lib/toast.svelte.js';
	import Gauge from '#lib/components/Gauge.svelte';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import LibraryCheck from '../pliki/LibraryCheck.svelte';

	/** @type {{ data: any }} */
	let { data } = $props();
	const tr = useTr();
	const VIEWS = [['stan', 'Stan', 'health'], ['powtorki', 'Powtórki', 'copy'], ['miejsce', 'Miejsce', 'disk'], ['urzadzenia', 'Urządzenia', 'tv']];
	const R = later(() => (data.result ? Promise.resolve(data.result).then((/** @type {any} */ v) => ({ view: data.view, ...v })) : null));
	/** The answer of the view that is open, not of the one before it. @type {any} */
	const r = $derived(R.ready && /** @type {any} */ (R.value)?.view === data.view ? R.value : null);
	const operatorWhy = $derived(roleBlock(page.data.user?.role, 'operator')), adminWhy = $derived(roleBlock(page.data.user?.role, 'admin'));
	let busy = $state(false), checking = $state(/** @type {any} */ (null));
	/** @type {Record<string, number>} */
	let more = $state({});
	const FEW = 5;
	const inFiles = (/** @type {string} */ p) => `/maszyna/pliki?p=${encodeURIComponent(p.split('/').slice(0, -1).join('/') || '/')}`;
	const films = (/** @type {number} */ n) => `${n} ${plural(n, 'pozycja', 'pozycje', 'pozycji')}`;
	const act = () => {
		busy = true;
		return async (/** @type {{ result: any }} */ { result }) => {
			const d = result.data ?? {};
			if (d.actOk || d.actError) toast(result.type === 'success' ? 'ok' : 'bad', d.actOk ?? d.actError);
			await invalidate('app:library');
			busy = false;
		};
	};

	// ---- the same film twice ----
	/** @type {Record<string, { busy?: boolean, same?: boolean, how?: string, error?: string }>} */
	let same = $state({});
	async function compare(/** @type {any} */ t) {
		same[t.key] = { busy: true };
		const x = await fetch(`/maszyna/biblioteka/porownaj?a=${encodeURIComponent(t.copies[0].path)}&b=${encodeURIComponent(t.copies[1].path)}`).then((q) => q.json()).catch(() => ({ error: 'Nie udało się porównać plików.' }));
		same[t.key] = x.error || x.message ? { error: x.error ?? x.message } : x;
	}
	let withVersions = $state(false);
	const pairs = $derived(data.view === 'powtorki' && r?.list ? r.list.filter((/** @type {any} */ t) => withVersions || t.how !== 'versions') : []);
	const HOW = /** @type {Record<string, [string, string]>} */ ({ same: ['info', 'Prawdopodobnie ten sam plik dwa razy'], copies: ['info', 'Dwie kopie jednego filmu'], versions: ['ok', 'Wersje jednego filmu, tak ma być'], season: ['warn', 'To raczej różne odcinki. Jeden leży w folderze innego sezonu, niż ma w nazwie. Nie usuwaj żadnego.'], number: ['warn', 'Nazwy są różne, a numer ten sam. Sprawdź, czy to na pewno jeden film.'] });

	// ---- devices ----
	let app = $state('all'), find = $state(''), shown = $state(40);
	const fits = $derived(data.view === 'urzadzenia' && r?.rows ? r.rows.filter((/** @type {any} */ x) => (app === 'all' ? x.hard : x.apps[app].way === 'convert' || x.apps[app].way === 'unknown') && (!find || x.title.toLowerCase().includes(find.toLowerCase()))) : []);
	const anyRow = $derived(data.view === 'urzadzenia' && find && r?.rows ? r.rows.filter((/** @type {any} */ x) => x.title.toLowerCase().includes(find.toLowerCase())) : fits);
	const days = (/** @type {number} */ d) => (d < 1 ? 'mniej niż dzień' : d > 730 ? 'ponad 2 lata' : `ok. ${Math.round(d)} ${plural(Math.round(d), 'dzień', 'dni', 'dni')}`);
</script>

<svelte:head><title>{tr('Biblioteka · Maszyna · LisekMovie Panel')}</title></svelte:head>

{#snippet moreOf(/** @type {string} */ key, /** @type {number} */ all)}
	{#if all > (more[key] ?? FEW)}<button class="ghost" onclick={() => (more[key] = (more[key] ?? FEW) + 50)}>{tr(`Pokaż więcej (zostało ${all - (more[key] ?? FEW)})`)}</button>{/if}
{/snippet}

{#if !data.configured}
	<p class="mute section">{tr('Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.')}</p>
{:else if data.old}
	<section class="section"><header><h1>{tr('Biblioteka')}</h1></header>
		<Verdict v={{ level: 'info', title: 'Zaktualizuj agenta na maszynie', text: 'Ta strona potrzebuje agenta i pomocnika administratora w wersji 13.' }} />
		<p>{tr(data.own ? 'W folderze panelu uruchom po kolei:' : 'Połącz się z maszyną przez SSH i wklej po kolei. Hasła nie widać podczas wpisywania.')}</p>{#each data.setup ?? [] as c}<p><code class="cmdline">{c}</code></p>{/each}</section>
{:else if checking}
	<section class="section"><header><h1>{tr('Nazwy i plakaty')}: {checking.label}</h1></header>
		<LibraryCheck root={checking} href={(p) => `/maszyna/pliki?p=${encodeURIComponent(p)}`} back={() => (checking = null)} /></section>
{:else}
	<section class="section">
		<header><h1>{tr('Biblioteka')}</h1><Help text="Stan całej biblioteki: co wymaga poprawy, co jest dwa razy, ile zostało miejsca i co zagra na jakim urządzeniu. Panel czyta to, co serwer już wie o plikach. Sam niczego tu nie usuwa i nie zmienia nazw." /></header>
		<nav class="views" aria-label={tr('Co pokazać')}>
			{#each VIEWS as [id, label, icon]}<a class="btn" class:on={data.view === id} aria-current={data.view === id ? 'page' : undefined} href="?widok={id}"><Icon name={icon} size={16} />{tr(label)}</a>{/each}
			<form method="POST" action="?/refresh" use:enhance={act}><button disabled={busy || !r}><Icon name={busy ? 'spinner' : 'refresh'} size={16} class={busy ? 'spin' : ''} />{tr('Sprawdź jeszcze raz')}</button></form>
		</nav>

		{#if !r}
			<p class="mute wait" role="status"><Icon name="spinner" size={16} class="spin" />{tr('Czytam bibliotekę…')}</p>
		{:else if r.error}
			<Verdict v={{ level: 'bad', title: 'Nie udało się odczytać biblioteki', text: r.error }} />
		{:else if data.view === 'stan'}
			{@const bad = r.groups.filter((/** @type {any} */ g) => g.level !== 'info').reduce((/** @type {number} */ s, /** @type {any} */ g) => s + g.count, 0)}
			<Verdict hero v={!r.total ? { level: 'info', title: 'Biblioteka jest pusta', text: 'Dodaj pierwszy film w zakładce Pliki.' } : bad ? { level: 'warn', title: `Do sprawdzenia: ${bad}`, text: `Serwer zna ${films(r.total)}. Najważniejsze są na górze.` } : { level: 'ok', title: 'Biblioteka jest w dobrym stanie', text: `Serwer zna ${films(r.total)}. Nie ma niczego pilnego.` }} />
			{#if r.unread}<p class="small mute">{tr(`Serwer nie zajrzał jeszcze do ${r.unread} ${plural(r.unread, 'pliku', 'plików', 'plików')}, więc nic o nich nie wiadomo.`)}</p>{/if}
			{#each r.groups as g (g.kind)}
				<article class="card lvl-{g.level}">
					<h2><Icon name={g.level} size={18} />{tr(g.label)} <span class="mute">({g.count})</span></h2>
					{#if g.next}<p class="small">{tr(g.next)}{#if g.kind.startsWith('duplicate') || g.kind === 'same_file'}{' '}<a href="?widok=powtorki">{tr('Pokaż powtórki')}</a>{/if}</p>{/if}
					<ul>
						{#each g.list.slice(0, more[g.kind] ?? FEW) as i (i.key)}
							<li><span class="main"><b>{i.title || i.path?.split('/').pop()}</b><span class="small mute">{i.library}{#if i.more}{' · '}{tr(i.more)}{/if}</span></span>
								<span class="row">{#if i.path}<a class="btn ghost" href={inFiles(i.path)}><Icon name="folder" size={16} />{tr('Pokaż w plikach')}</a>{/if}
									<form method="POST" action="?/hide" use:enhance={act}><input type="hidden" name="key" value={i.key} /><input type="hidden" name="title" value="{tr(g.label)}: {i.title}" /><button class="ghost" disabled={busy || !!operatorWhy} title={tr(operatorWhy ?? 'Nie pokazuj tego więcej')}><Icon name="eye" size={16} />{tr('Ukryj')}</button></form></span></li>
						{/each}
					</ul>
					{@render moreOf(g.kind, g.list.length)}
				</article>
			{/each}
			{#if r.foreignCount}
				<article class="card lvl-info">
					<h2><Icon name="language" size={18} />{tr('W pliku nie zapisano polskiego dźwięku ani napisów')} <span class="mute">({r.foreignCount})</span></h2>
					<p class="small">{tr('Panel wierzy temu, co zapisano w pliku, a to bywa pomyłką: film może mówić po polsku, choć w pliku jest oznaczony jako angielski. Napisów w osobnym pliku obok filmu tu nie widać.')}{#if r.untold}{' '}{tr(`W ${r.untold} ${plural(r.untold, 'pliku', 'plikach', 'plikach')} nie zapisano języka, więc nie wiadomo.`)}{/if}</p>
					<ul>{#each r.foreign.slice(0, more.foreign ?? FEW) as f (f.path)}<li><span class="main"><b>{f.title}</b><span class="small mute">{f.library}{#if f.n > 1}{' · '}{f.n} {tr(plural(f.n, 'odcinek', 'odcinki', 'odcinków'))}{/if}{#if f.langs?.length}{' · '}{tr('zapisany język dźwięku:')} {f.langs.join(', ')}{/if}</span></span><a class="btn ghost" href={inFiles(f.path)}><Icon name="folder" size={16} />{tr('Pokaż w plikach')}</a></li>{/each}</ul>
					{@render moreOf('foreign', r.foreign.length)}
				</article>
			{/if}
			{#if data.roots.length}
				<article class="card">
					<h2><Icon name="search" size={18} />{tr('Nazwy, plakaty i dziury w numerach')}</h2>
					<p class="small">{tr('Panel przejdzie po folderach i powie, czego brakuje. Trwa to dłużej, bo zagląda do każdego folderu.')}</p>
					<ul>{#each data.roots as x (x.path)}<li><span class="main"><b>{x.label}</b><span class="small mute">{x.path}</span></span><span class="row"><button onclick={() => (checking = x)}><Icon name="search" size={16} />{tr('Sprawdź foldery')}</button>
						{#if data.actionsEnabled}<form method="POST" action="?/scan" use:enhance={act}><input type="hidden" name="dir" value={x.path} /><button class="ghost" disabled={busy || !!operatorWhy} title={operatorWhy ? tr(operatorWhy) : undefined}><Icon name="refresh" size={16} />{tr('Odśwież na serwerze')}</button></form>{/if}</span></li>{/each}</ul>
				</article>
			{/if}
			<p class="small notice"><Icon name="info" size={14} /> {tr('Panel nie zmienia nazw filmów, które serwer już zna. Po zmianie nazwy postęp oglądania zostałby przy starej, dopóki serwer nie nauczy się tego łączyć.')}</p>
			{#if r.hidden.length}
				<details><summary>{tr('Ukryte')} ({r.hidden.length})</summary><ul>{#each r.hidden as h (h.key)}<li><span class="main"><b>{h.title}</b><span class="small mute">{tr('ukrył(a):')} {h.by}</span></span><form method="POST" action="?/show" use:enhance={act}><input type="hidden" name="key" value={h.key} /><input type="hidden" name="title" value={h.title} /><button class="ghost" disabled={busy || !!operatorWhy}><Icon name="undo" size={16} />{tr('Pokaż z powrotem')}</button></form></li>{/each}</ul></details>
			{/if}

		{:else if data.view === 'powtorki'}
			<Verdict hero v={r.count ? { level: 'info', title: `Powtarza się: ${r.count}`, text: `Mniejsze kopie zajmują razem ${bytes(r.extra)}. Panel tylko porównuje. Którą kopię zostawić, wybierasz sam.` } : { level: 'ok', title: 'Nic się nie powtarza', text: 'Każdy film i odcinek jest w bibliotece jeden raz.' }} />
			{#if r.count}<p class="small notice"><Icon name="info" size={14} /> {tr('Zanim przeniesiesz kopię do kosza, sprawdź na serwerze, przy której jest postęp oglądania i miejsce na listach. Zostają one przy swoim pliku.')}</p>{/if}
			{#if r.slips}<p class="small notice"><Icon name="warn" size={14} /> {tr(`Oprócz tego ${r.slips} ${plural(r.slips, 'para ma', 'pary mają', 'par ma')} raczej zły numer w nazwie, a nie powtórkę. Są opisane na liście.`)}</p>{/if}
			{#if r.versions}<label class="chk"><input type="checkbox" bind:checked={withVersions} />{tr('Pokaż też wersje, które mają być osobno')} ({r.versions})</label>{/if}
			{#each pairs.slice(0, more.pairs ?? 20) as t (t.key)}
				{@const q = same[t.key]}
				<article class="card lvl-{HOW[t.how][0]}">
					<h2>{t.title}</h2><p class="small mute">{t.library} · {tr(HOW[t.how][1])}</p>
					<div class="copies">{#each t.copies as c, i (c.path)}
						<div><b>{tr(`Kopia ${i + 1}`)} · {bytes(c.size ?? 0)}</b><span>{c.text ? tr(c.text) : tr('Serwer jeszcze nie zajrzał do tego pliku')}</span>{#if c.polish}<span class="small">{tr(c.polish)}</span>{/if}<span class="small mute path">{c.path}</span><a class="btn ghost" href={inFiles(c.path)}><Icon name="folder" size={16} />{tr('Pokaż w plikach')}</a></div>{/each}</div>
					{#if t.compare && t.how !== 'same'}
						{#if t.compare.better.length}<p class="small"><Icon name="ok" size={14} /> {tr('Kopia 1 jest lepsza:')} {t.compare.better.map((/** @type {string} */ x) => tr(x)).join(', ')}</p>{/if}
						{#if t.compare.worse.length}<p class="small"><Icon name="info" size={14} /> {tr('Kopia 1 jest gorsza:')} {t.compare.worse.map((/** @type {string} */ x) => tr(x)).join(', ')}</p>{/if}
						{#if t.compare.verdict === 'same'}<p class="small">{tr('Obraz, dźwięk i języki są takie same. Różni je tylko rozmiar pliku.')}</p>{/if}
					{/if}
					{#if t.how === 'same' && t.copies.length === 2}
						{#if q && !q.busy}<p class="small" role="status">{tr(q.error ?? (!q.same ? 'To różne pliki, choć mają ten sam rozmiar.' : q.how === 'link' ? 'To jeden plik widoczny w dwóch miejscach. Usunięcie jednego nie zwolni miejsca.' : 'Sprawdzone próbki obu plików są takie same.'))}</p>
						{:else}<button disabled={q?.busy} onclick={() => compare(t)}><Icon name={q?.busy ? 'spinner' : 'search'} size={16} class={q?.busy ? 'spin' : ''} />{tr('Porównaj zawartość')}</button>{/if}
					{/if}
				</article>
			{/each}
			{#if pairs.length > (more.pairs ?? 20)}<button onclick={() => (more.pairs = (more.pairs ?? 20) + 50)}>{tr(`Pokaż więcej (zostało ${pairs.length - (more.pairs ?? 20)})`)}</button>{/if}

		{:else if data.view === 'miejsce'}
			<div class="disks">{#each r.disks as d (d.dev)}
				<Gauge icon="disk" label={d.mount === '/' ? 'Dysk systemowy (/)' : (d.mount ?? d.dev)} value={d.pct} warn={data.limits.warn} bad={data.limits.bad} meaning={{ ok: 'Miejsca wystarczy.', warn: 'Warto niedługo posprzątać.', bad: 'Zwolnij miejsce.' }} note="wolne {bytes(d.free)} z {bytes(d.size)}">
					<p class="small">{tr('Na tym dysku:')} {d.places.map((/** @type {any} */ p) => tr(p.label)).join(', ')}</p>
					{#if d.outlook}
						<p class="small">{#if d.outlook.left != null}{tr(`Przybywa ok. ${bytes(d.outlook.perDay)} dziennie. Miejsce skończy się za ${days(d.outlook.left)}.`)}{:else}{tr('Zajętość się nie zwiększa.')}{/if}</p>
						<p class="small">{tr(`Za 30 dni: ${d.outlook.in30}%, za 90 dni: ${d.outlook.in90}%`)} <span class="mute">({tr(`z ostatnich ${d.outlook.days} dni`)})</span></p>
					{:else}<p class="small mute">{tr('Prognoza na 30 i 90 dni pojawi się po trzech dniach działania panelu.')}</p>{/if}
				</Gauge>{/each}</div>
			<article class="card"><h2>{tr('Co ile zajmuje')}</h2>
				<table class="stack small"><thead><tr><th>{tr('Biblioteka')}</th><th class="num">{tr('Plików')}</th><th class="num">{tr('Rozmiar')}</th><th class="num">{tr('Dodane w 30 dni')}</th></tr></thead>
					<tbody>{#each r.libraries as l (l.name + l.type)}<tr><td data-l={tr('Biblioteka')}>{l.name}</td><td class="num" data-l={tr('Plików')}>{l.items}</td><td class="num" data-l={tr('Rozmiar')}>{bytes(l.bytes)}{#if l.unknown}{' '}<span class="mute">({tr(`bez ${l.unknown} plików o nieznanym rozmiarze`)})</span>{/if}</td><td class="num" data-l={tr('Dodane w 30 dni')}>{l.month ? bytes(l.month) : '—'}</td></tr>{/each}</tbody></table>
			</article>
			<article class="card"><h2>{tr('Kiedy ostrzegać')}</h2>
				<p class="small">{tr('Te progi działają w całym panelu, także w powiadomieniach. Dotyczą dysków maszyny.')}</p>
				<form class="row" method="POST" action="?/limits" use:enhance={act}>
					<label>{tr('Ostrzeżenie od')} <span><input type="number" name="warn" min="50" max="98" required value={data.limits.warn} /> %</span></label>
					<label>{tr('Alarm od')} <span><input type="number" name="bad" min="51" max="99" required value={data.limits.bad} /> %</span></label>
					<button disabled={busy || !!adminWhy}>{tr('Zapisz')}</button>
				</form>{#if adminWhy}<p class="small mute"><Icon name="lock" size={13} /> {tr(adminWhy)}</p>{/if}
			</article>

		{:else}
			<MachineFacts items={[['play', 'Odtworzenia w 30 dni', r.stats.plays], ['clock', 'Obejrzane godziny', r.stats.hours], ['cpu', 'Z przeliczaniem obrazu', r.stats.plays ? `${Math.round((r.stats.transcoded / r.stats.plays) * 100)}%` : null]]} />
			<p class="small">{tr('Panel porównuje każdy plik z tym, co aplikacje mówią serwerowi o sobie, i z tym, jak film naprawdę był odtwarzany w ostatnich 90 dniach. Gdy zależy to od modelu telefonu albo telewizora, pisze, że nie udało się potwierdzić.')}</p>
			<div class="apps">{#each Object.entries(PLAYERS) as [id, p] (id)}{@const s = r.sums[id]}
				<button class="card" class:on={app === id} aria-pressed={app === id} onclick={() => { app = app === id ? 'all' : id; shown = 40; }}>
					<b><Icon name={p.icon} size={18} />{tr(p.label)}</b>
					<span class="small ok">{tr('Obraz bez przeliczania:')} {s.direct + s.light}</span><span class="small" class:warn={s.convert}>{tr('Serwer przelicza obraz:')} {s.convert}</span><span class="small mute">{tr('Nie potwierdzono:')} {s.unknown}</span>
					<span class="small mute">{tr(r.watched[id] ? `Oglądane: ${r.watched[id]} razy w 90 dni` : 'Nikt tu nie oglądał w 90 dni')}</span>
				</button>{/each}</div>
			<label class="find">{tr('Sprawdź jeden tytuł')} <input type="search" bind:value={find} placeholder={tr('np. Dark')} /></label>
			<h2>{tr(find ? 'Znalezione' : app === 'all' ? 'Filmy, przy których serwer musi przeliczać obraz' : `Do sprawdzenia: ${PLAYERS[app].label}`)} <span class="mute">({anyRow.length})</span></h2>
			{#if !anyRow.length}<p class="mute">{tr(find ? 'Nie ma takiego tytułu.' : 'Nic takiego nie ma w bibliotece.')}</p>{/if}
			<ul class="fits">{#each anyRow.slice(0, shown) as x (x.path)}
				<li><span class="main"><b>{x.title}</b><span class="small mute">{#if x.episode}{x.n} {tr(plural(x.n, 'odcinek', 'odcinki', 'odcinków'))}{' · '}{/if}{x.text}</span></span>
					<span class="ways">{#each Object.entries(PLAYERS).filter(([id]) => find || app === 'all' || app === id) as [id, p] (id)}{@const w = x.apps[id]}
						<span class="way small lvl-{WAYS[w.way].level}"><Icon name={WAYS[w.way].icon} size={14} /><span><b>{tr(p.label)}:</b> {tr(WAYS[w.way].label)}{#if w.by === 'seen'}{' '}({tr(`sprawdzone, ${w.n} ${plural(w.n, 'odtworzenie', 'odtworzenia', 'odtworzeń')}`)}{#if w.stalls}, {tr(`zacięcia: ${w.stalls}`)}{/if}){:else if w.by === 'alike'}{' '}({tr('tak było przy podobnym pliku')}){/if}{#if w.why.length && w.way !== 'direct'}. {w.why.map((/** @type {string} */ y) => tr(y)).join('. ')}{/if}</span></span>{/each}
						{#if x.pictureSubs}<span class="small mute">{tr('Ma napisy zapisane jako obrazki. Po ich włączeniu serwer przelicza obraz na każdym urządzeniu.')}</span>{/if}</span></li>{/each}</ul>
			{#if anyRow.length > shown}<button onclick={() => (shown += 100)}>{tr(`Pokaż więcej (zostało ${anyRow.length - shown})`)}</button>{/if}
			{#if r.more}<p class="small mute">{tr(`Lista jest skrócona o ${r.more} tytułów bez uwag.`)}</p>{/if}
		{/if}
		{#if r?.cut}<p class="small notice">{tr('Biblioteka ma ponad 40 000 plików. Panel pokazuje pierwsze 40 000.')}</p>{/if}
	</section>
{/if}

<style>
	.cmdline { overflow-wrap: anywhere; }
	.views, .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.views { margin: 14px 0; }
	.views .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	.wait { display: flex; gap: 8px; align-items: center; }
	article { margin-top: 14px; }
	h2 { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 6px; }
	article[class*='lvl-'][class*='card'] h2 :global(.ico.ico) { color: var(--ci); }
	ul { list-style: none; margin: 8px 0 0; padding: 0; }
	li { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; justify-content: space-between; padding: 8px 0; border-top: 1px solid var(--line); }
	.main { display: grid; flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
	.disks, .copies, .apps { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); margin: 14px 0; }
	.copies > div { display: grid; gap: 4px; align-content: start; justify-items: start; padding: 12px; border: 1px solid var(--line); border-radius: var(--radius); }
	.path { overflow-wrap: anywhere; }
	.apps { grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr)); }
	.apps button { display: grid; gap: 4px; justify-items: start; justify-content: start; text-align: left; white-space: normal; font-weight: 400; height: auto; margin: 0; }
	.apps button b { display: flex; gap: 8px; align-items: center; }
	.apps .on { border-color: var(--gold); }
	.ok { color: var(--ok-ink); } .warn { color: var(--warn-ink); }
	.find { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 14px 0; }
	.fits li { align-items: flex-start; }
	.ways { display: grid; gap: 4px; flex: 2 1 380px; min-width: 0; }
	.way { display: flex; gap: 6px; align-items: flex-start; }
	.way :global(.ico) { flex: none; margin-top: 3px; color: var(--ci); }
	.way b { font-weight: 600; }
	.chk { display: flex; gap: 8px; align-items: center; min-height: 44px; }
	details { margin-top: 14px; } summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
	form.row label { display: grid; gap: 4px; }
	form.row { align-items: flex-end; }
	input[type='number'] { width: 90px; }
	@media (max-width: 700px) { li { align-items: stretch; } .ways { flex-basis: 100%; } }
</style>
