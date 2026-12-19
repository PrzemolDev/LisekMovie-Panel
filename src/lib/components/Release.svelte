<!-- One release: notes in readable form and the files to download, with sizes and SHA-256 checksums. -->
<script>
	import Help from './Help.svelte';
	import { ago, bytes, when } from '#lib/format.js';
	import { notesBlocks, platformOf } from '#lib/notes.js';
	/** @type {{ rel: any, adv?: boolean, open?: boolean }} */
	let { rel, adv = false, open = true } = $props();
	let filesOpen = $state(false);
	$effect(() => { filesOpen = open; });
	const blocks = $derived(notesBlocks(rel.body));
	const total = $derived(rel.assets.reduce((/** @type {number} */ a, /** @type {any} */ x) => a + x.downloads, 0));
	let copied = $state('');
	async function copy(/** @type {string} */ s) {
		try { await navigator.clipboard.writeText(s); copied = s; setTimeout(() => (copied = ''), 1500); } catch {}
	}
</script>

<article class="card rel">
	<header>
		<h3><a href={rel.url} target="_blank" rel="noopener">{rel.name}</a></h3>
		{#if rel.draft}<span class="tag lvl-info" title="Szkic: przygotowane, ale jeszcze nieopublikowane. Ludzie go nie widzą.">szkic</span>{/if}
		{#if rel.pre}<span class="tag lvl-warn" title="Wersja testowa (pre-release): do sprawdzenia, może mieć błędy. Zwykli użytkownicy dostają tylko pełne wydania.">testowa</span>{/if}
		{#if rel.helper}<span class="tag lvl-info" title="Pomocnicze wydanie (np. kopia bibliotek potrzebnych do budowania). To nie jest wersja programu dla ludzi.">pomocnicze</span>{/if}
		{#if /beta|alpha|rc/i.test(rel.tag)}<span class="tag lvl-warn" title="Beta to wersja prawie gotowa, ale jeszcze sprawdzana. Może mieć błędy.">beta</span>{/if}
		<span class="mute small" title={when(rel.date)}>{rel.tag} · {ago(rel.date)} · {rel.assets.length} plików · {total} pobrań</span>
	</header>

	{#if blocks.length}
		<details {open}>
			<summary>Opis zmian (release notes) <Help text="Notatki wydania: co nowego w tej wersji, napisane przez autora. Zwykle po angielsku." /></summary>
			<div class="notes">
				{#each blocks as b}
					{#if b.type === 'h'}<h4>{b.text}</h4>{:else if b.type === 'li'}<p class="li">• {b.text}</p>{:else}<p>{b.text}</p>{/if}
				{/each}
			</div>
		</details>
	{/if}

	{#if rel.assets.length}
		<details class="files" bind:open={filesOpen}>
			<summary class="small">Pliki do pobrania ({rel.assets.length})</summary>
			<div class="row small mute">Co to jest SHA-256? <Help text="Suma kontrolna SHA-256 to „odcisk palca” pliku. Jeśli po pobraniu policzysz ją u siebie i wyjdzie tak samo, masz pewność, że plik dotarł cały i nikt go nie podmienił. W Windows: PowerShell, komenda Get-FileHash nazwa-pliku." /></div>
			<table class="stack">
				<thead><tr><th>Plik</th><th>System</th><th>Rozmiar</th><th>Pobrania</th><th>SHA-256</th></tr></thead>
				<tbody>
					{#each rel.assets as a}
						<tr>
							<td><a href={a.url} rel="noopener">{a.name}</a></td>
							<td>{platformOf(a.name)}</td>
							<td>{bytes(a.size)}</td>
							<td>{a.downloads}</td>
							<td>{#if a.digest}<button class="sha" onclick={() => copy(a.digest.replace(/^sha256:/, ''))} title="Kliknij, żeby skopiować">{copied === a.digest.replace(/^sha256:/, '') ? 'skopiowano' : adv ? a.digest.replace(/^sha256:/, '').slice(0, 16) + '…' : 'kopiuj'}</button>{:else}<span class="mute small">brak</span>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</details>
	{/if}
</article>

<style>
	.rel { display: flex; flex-direction: column; gap: 10px; }
	header { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
	h3 a { color: var(--ink); text-decoration: none; } h3 a:hover { color: var(--gold-ink); }
	.tag { font-size: 12px; font-weight: 700; color: var(--c); border: 1px solid var(--c); border-radius: 99px; padding: 0 8px; cursor: help; }
	summary { cursor: pointer; font-weight: 600; }
	.notes { padding: 6px 0 0 4px; font-size: 14px; max-height: 360px; overflow: auto; }
	.notes h4 { margin: 10px 0 4px; color: var(--gold-ink); }
	.li { padding-left: 10px; }
	.sha { min-height: 32px; font: 12px ui-monospace, Consolas, monospace; padding: 0 8px; }
	@media (max-width: 640px) { .sha { min-height: 40px; } }
</style>
