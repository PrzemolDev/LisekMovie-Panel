<script>
	import { useTr } from '#lib/i18n.js';
	import AuthCard from '#lib/components/AuthCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ data: { codes: string[], next: string } }} */
	let { data } = $props();
	let saved = $state(false);
	let copied = $state(false);
	async function copy() {
		try { await navigator.clipboard.writeText(data.codes.join('\n')); copied = true; } catch {}
	}
	const tr = useTr();
</script>

<AuthCard wide title="Zapisz kody odzyskiwania" step={3} steps={['Konto', 'Telefon (2FA)', 'Kody odzyskiwania']}>
	<p class="sub">{tr("Konto gotowe. To są")} <b>{tr("kody odzyskiwania")}</b>{tr(": każdy działa jeden raz, zamiast kodu z telefonu, gdy zgubisz telefon.")} <b>{tr("Zapisz je teraz")}</b> {tr("(wydrukuj albo zapisz w menedżerze haseł). Panel pokazuje je tylko ten jeden raz.")}</p>
	<ol class="codes">{#each data.codes as c}<li><code>{tr(c)}</code></li>{/each}</ol>
	<button onclick={copy}><Icon name={copied ? 'check' : 'copy'} size={16} />{tr(copied ? 'Skopiowano' : 'Kopiuj kody')}</button>
	<label class="chk"><input type="checkbox" bind:checked={saved} /> {tr("Zapisałem kody w bezpiecznym miejscu")}</label>
	<a class="btn primary" class:disabled={!saved} href={saved ? data.next : undefined} aria-disabled={!saved}>{tr(data.next === '/' ? 'Przejdź do panelu' : 'Dalej')}<Icon name="chevron" size={16} /></a>
</AuthCard>

<style>
	.sub { color: var(--ink-2); margin: 6px 0 0; }
	.codes { columns: 2; font-size: 16px; padding: 14px 14px 14px 36px; background: var(--surface-2); border-radius: var(--radius); margin: 14px 0; }
	.chk { display: flex; gap: 8px; align-items: center; font-weight: 400; }
	.chk input { width: auto; min-height: 0; }
	.btn { margin-top: 12px; width: 100%; min-height: 44px; }
	.disabled { opacity: 0.5; pointer-events: none; }
</style>
