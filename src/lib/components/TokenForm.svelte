<!-- Paste a GitHub token, test it and save it. Used in Settings and in the first-run wizard. -->
<script>
	import { enhance } from '$app/forms';
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	import SecondCheck from './SecondCheck.svelte';
	/**
	 * `check`: ask for the second check for this kind of token. `result`: the answer of the last test or save.
	 * @type {{ test: string, save: string, kinds?: boolean, check?: (which: 'read'|'write') => boolean, blocked?: Record<string, string|null>, result?: any }}
	 */
	let { test, save, kinds = false, check = () => false, blocked = {}, result = null } = $props();
	let which = $state(/** @type {'read'|'write'} */ ('read'));
	let token = $state('');
	let code = $state('');
	let ready = $state(false);
	let busy = $state('');
	const why = $derived(blocked[which] ?? null);
	const guarded = $derived(check(which));
	const tr = useTr();
</script>

<form
	method="POST" action={save} class="token"
	use:enhance={({ action }) => {
		busy = action.search.includes('Test') ? 'test' : 'save';
		const saving = busy === 'save';
		return async ({ update }) => {
			await update({ reset: false });
			busy = '';
			if (saving) code = '';
			if (saving && result?.ok) token = '';
		};
	}}
>
	{#if kinds}
		<label for="tk-which">{tr('Który token')}</label>
		<select id="tk-which" name="which" bind:value={which}>
			<option value="read">{tr('Do czytania (podstawowy)')}</option>
			<option value="write">{tr('Do akcji (zapis na GitHubie)')}</option>
		</select>
	{/if}
	<label for="tk-value">{tr('Token GitHuba')}</label>
	<input id="tk-value" name="token" type="password" autocomplete="off" spellcheck="false" bind:value={token} />
	{#if why}<p class="small mute">{tr(why)}</p>{/if}
	{#if guarded && !why}<SecondCheck bind:code bind:ready />{/if}
	{#if result}
		<p class={result.level === 'bad' ? 'err' : 'ok'} role={result.level === 'bad' ? 'alert' : 'status'}>{tr(result.text)}</p>
		{#if result.hidden?.length}<p class="small mute">{tr('Nie widzi:')} {result.hidden.join(', ')}</p>{/if}
	{/if}
	<div class="btns">
		<button formaction={test} formnovalidate disabled={!!busy}><Icon name={busy === 'test' ? 'spinner' : 'refresh'} size={16} class={busy === 'test' ? 'spin' : ''} />{tr('Przetestuj')}</button>
		<button class="primary" disabled={!!busy || !!why || !token.trim() || (guarded && !ready)}><Icon name={busy === 'save' ? 'spinner' : 'check'} size={16} class={busy === 'save' ? 'spin' : ''} />{tr('Zapisz token')}</button>
	</div>
</form>

<style>
	.token { display: grid; gap: 8px; max-width: 560px; }
	.token p { margin: 0; }
	.btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
	.btns button { min-height: 44px; }
</style>
