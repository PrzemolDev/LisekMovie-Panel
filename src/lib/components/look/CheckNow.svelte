<!-- When the data was last checked, and a button to check again now. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { page } from '$app/state';
	import { ago } from '#lib/format.js';
	import { refreshNow } from '#lib/refresh.js';
	import Icon from '../Icon.svelte';
	let busy = $state(false);
	async function go() {
		busy = true;
		await refreshNow().finally(() => (busy = false));
	}
	const tr = useTr();
</script>

{#if page.data.status?.updatedAt}<span class="small mute">{tr('sprawdzono')} {tr(ago(page.data.status.updatedAt))}</span>{/if}
<button onclick={go} disabled={busy}><Icon name="refresh" size={16} class={busy ? 'spin' : ''} />{tr('Sprawdź teraz')}</button>
