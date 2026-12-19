<script>
	/** @type {{ data: { codes: string[] } }} */
	let { data } = $props();
	let saved = $state(false);
	let copied = $state(false);
	async function copy() {
		try { await navigator.clipboard.writeText(data.codes.join('\n')); copied = true; } catch {}
	}
</script>

<div class="auth card">
	<h1>Pierwsze uruchomienie</h1>
	<h2>Krok 3 z 3: kody odzyskiwania</h2>
	<p>Konto gotowe. To są <b>kody odzyskiwania</b>: każdy działa jeden raz, zamiast kodu z telefonu, gdy zgubisz telefon. <b>Zapisz je teraz</b> (wydrukuj albo zapisz w menedżerze haseł). Panel pokazuje je tylko ten jeden raz.</p>
	<ol class="codes">{#each data.codes as c}<li><code>{c}</code></li>{/each}</ol>
	<button onclick={copy}>{copied ? 'Skopiowano' : 'Kopiuj kody'}</button>
	<label class="chk"><input type="checkbox" bind:checked={saved} /> Zapisałem kody w bezpiecznym miejscu</label>
	<a class="btn primary" class:disabled={!saved} href={saved ? '/' : undefined} aria-disabled={!saved}>Przejdź do panelu</a>
</div>

<style>
	.auth { max-width: 520px; margin: 6vh auto; }
	h2 { margin: 14px 0 6px; color: var(--gold-ink); }
	.codes { columns: 2; font-size: 16px; padding-left: 22px; }
	.chk { display: flex; gap: 8px; align-items: center; font-weight: 400; }
	.chk input { width: auto; min-height: 0; }
	.btn { margin-top: 12px; }
	.disabled { opacity: 0.5; pointer-events: none; }
</style>
