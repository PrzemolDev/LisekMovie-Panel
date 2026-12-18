<!-- A button that asks "are you sure?" in the page before it submits a form action. -->
<script>
	import { enhance } from '$app/forms';
	/** @type {{ action: string, label: string, text: string, fields?: Record<string, string>, danger?: boolean, disabled?: boolean, onDone?: (r: any) => void }} */
	let { action, label, text, fields = {}, danger = false, disabled = false, onDone } = $props();
	let open = $state(false);
	let busy = $state(false);
</script>

{#if !open}
	<button type="button" class:danger {disabled} onclick={() => (open = true)}>{label}</button>
{:else}
	<form
		method="POST"
		{action}
		class="confirm card"
		use:enhance={() => {
			busy = true;
			return async ({ result, update }) => {
				busy = false;
				open = false;
				await update({ reset: false });
				onDone?.(result);
			};
		}}
	>
		{#each Object.entries(fields) as [k, v]}<input type="hidden" name={k} value={v} />{/each}
		<p><b>{label}?</b></p>
		<p class="small">{text}</p>
		<p class="small mute">Ta czynność zostanie zapisana w dzienniku zdarzeń.</p>
		<div class="row">
			<button class="primary" class:danger disabled={busy}>{busy ? 'Wysyłam…' : `Tak, ${label.toLowerCase()}`}</button>
			<button type="button" onclick={() => (open = false)} disabled={busy}>Nie</button>
		</div>
	</form>
{/if}

<style>
	.confirm { border-color: var(--gold); max-width: 520px; }
	.confirm p { margin: 4px 0; }
	.row { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
	.danger { border-color: var(--bad); }
	button.primary.danger { background: var(--bad); color: #fff; }
</style>
