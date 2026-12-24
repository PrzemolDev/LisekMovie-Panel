<script>
	import { useTr } from '#lib/i18n.js';
	import AuthCard from '#lib/components/AuthCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import TokenForm from '#lib/components/TokenForm.svelte';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const tr = useTr();
</script>

<svelte:head><title>{tr('Połącz z GitHubem · LisekMovie Panel')}</title></svelte:head>

<AuthCard wide title="Połącz z GitHubem">
	{#if data.has}
		<p class="sub" role="status">{tr(form?.token?.text ?? 'Panel ma już token GitHuba.')}</p>
		{#if form?.token?.hidden?.length}<p class="small mute">{tr('Nie widzi:')} {form.token.hidden.join(', ')}</p>{/if}
		<a class="btn primary" href={data.next}>{tr('Przejdź do panelu')}<Icon name="chevron" size={16} /></a>
	{:else}
		<p class="sub">{tr('Panel czyta z GitHuba testy, wersje i wydania. Z tokenem GitHub pozwala na 5000 zapytań na godzinę, bez niego tylko na 60.')}</p>
		<ol>
			<li>{tr('Otwórz')} <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{tr('nowy token na GitHubie')}</a>.</li>
			<li>{tr('Wybierz repozytoria LisekMovie i uprawnienia tylko do odczytu (Read-only): Actions, Contents, Issues, Pull requests, Dependabot alerts.')}</li>
			<li>{tr('Kliknij „Generate token”, skopiuj go i wklej tutaj.')}</li>
		</ol>
		<TokenForm test="?/tokenTest" save="?/token" result={form?.token} />
		<a class="btn skip" href={data.next}>{tr('Pomiń, zrobię to później')}</a>
	{/if}
</AuthCard>

<style>
	.sub { color: var(--ink-2); margin: 6px 0 0; }
	ol { padding-left: 22px; display: grid; gap: 6px; }
	.btn { margin-top: 12px; width: 100%; min-height: 44px; }
</style>
