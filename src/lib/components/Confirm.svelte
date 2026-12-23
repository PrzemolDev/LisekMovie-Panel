<!-- An action button that asks first, in a modal: what will happen, whether watching is interrupted, then
     "Anuluj" or the action. While it runs the button shows a spinner and cannot be clicked twice; the result
     comes as a toast in plain words. A blocked action stays visible, greyed, with the reason under it. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Icon from './Icon.svelte';
	import Watching from './Watching.svelte';
	import { toast } from '#lib/toast.svelte.js';
	import { page } from '$app/state';
	import { requiredRole, roleBlock } from '#lib/roles.js';
	import SecondCheck from './SecondCheck.svelte';
	/**
	 * effects: what will happen, point by point, instead of `text`: icon, sentence, level (ok, warn, bad).
	 * wait: the server runs it only after 30 seconds, in which it can be called off.
	 * @type {{ action: string, label: string, title?: string, text?: string, fields?: Record<string, string>, danger?: boolean, primary?: boolean,
	 *   disabled?: boolean, blocked?: string|null, interrupts?: string|null, icon?: string, okText?: string,
	 *   onDone?: (r: any) => void, totp?: boolean, small?: boolean, wait?: boolean, effects?: [string, string, string?][], extra?: import('svelte').Snippet }}
	 */
	let { action, label, title = label, text, effects = [], wait = false, fields = {}, danger = false, primary = false, disabled = false, blocked = null, interrupts = null, icon, okText, onDone, totp = false, small = false, extra } = $props();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	let busy = $state(false);
	/** While the dialog is open: ask who is watching only then. */
	let open = $state(false);
	/** The first text message in an action's answer whose key matches, e.g. repoOk or actError. @param {any} d @param {RegExp} re */
	const pick = (d, re) => Object.entries(d ?? {}).find(([k, v]) => re.test(k) && typeof v === 'string')?.[1];
	const id = 'c' + Math.random().toString(36).slice(2, 8);
	// The same rule the server checks: a role that can't do this sees the button grey, with the reason.
	const roleWhy = $derived(roleBlock(page.data.user?.role, requiredRole(page.route.id, action.replace(/^\?\/|&.*$/g, ''), (n) => (fields[n] != null ? [String(fields[n])] : []))));
	const why = $derived(roleWhy ?? blocked);
	let code = $state('');
	let ready = $state(false);
	let asking = $state(false);
	// How much is at stake, in one word, the same everywhere.
	const level = $derived(wait ? ['bad', 'bardzo ważna akcja'] : totp || danger ? ['warn', 'groźna akcja'] : ['run', 'ważna akcja']);
	/** People watching right now, when the action would interrupt them. */
	let watching = $state(0);
	let knows = $state(false);
	const tr = useTr();
</script>

<span class="cf">
	<button type="button" class:danger class:primary class:small disabled={disabled || !!why || busy} aria-describedby={why ? id + 'b' : undefined} onclick={() => { open = true; dlg?.showModal(); }}>
		{#if busy}<Icon name="spinner" size={16} class="spin" />{:else if icon}<Icon name={icon} size={16} />{/if}{tr(label)}{#if interrupts}<span class="int" title={tr("Przerywa oglądanie")}><Icon name="pause" size={14} /></span>{/if}
	</button>
	{#if why}<span class="why" id="{id}b"><Icon name="lock" size={13} />{tr(why)}</span>{/if}
</span>

<dialog bind:this={dlg} aria-labelledby="{id}t" class:danger onclose={() => { open = knows = false; watching = 0; }} onclick={(e) => e.target === dlg && !busy && dlg?.close()}>
	<form
		method="POST"
		{action}
		use:enhance={() => {
			busy = true;
			return async ({ result, update }) => {
				busy = false;
				code = '';
				dlg?.close();
				await update({ reset: false });
				if (result.type === 'success') toast('ok', pick(/** @type {any} */ (result).data, /^(actOk|ok|\w+Ok)$/) ?? okText ?? `${label}: gotowe`);
				else if (result.type === 'failure') toast('bad', pick(/** @type {any} */ (result).data, /^(actError|error|err|\w+Error)$/) ?? `${label}: nie udało się`, 'Szczegóły są na stronie. Możesz spróbować jeszcze raz.');
				else if (result.type === 'error') toast('bad', `${label}: nie udało się`, 'Panel nie dostał odpowiedzi. Sprawdź połączenie i spróbuj ponownie.');
				onDone?.(result);
			};
		}}
	>
		{#each Object.entries(fields) as [k, v]}<input type="hidden" name={k} value={v} />{/each}
		<header><h2 id="{id}t">{tr(title)}?</h2><span class="chip lvl-{level[0]}">{tr(level[1])}</span></header>
		{#if effects.length}
			<h3>{tr('Co się stanie')}</h3>
			<ul class="fx">{#each effects as [fi, ft, fl]}<li class="lvl-{fl ?? 'info'}"><Icon name={fi} size={18} /><span>{tr(ft)}</span></li>{/each}</ul>
		{/if}
		{#if text}<p>{tr(text)}</p>{/if}
		{@render extra?.()}
		{#if interrupts}<p class="warnline"><Icon name="pause" size={16} /><span><b>{tr("Przerwa w oglądaniu.")}</b> {tr(interrupts)}</span></p>{#if open}<Watching bind:count={watching} />{/if}{/if}
		{#if interrupts && watching}<label class="know"><input type="checkbox" bind:checked={knows} required /> {tr('Wiem, że ktoś teraz ogląda')}</label>{/if}
		{#if wait}<p class="small">{tr('Po potwierdzeniu masz jeszcze 30 sekund, żeby to anulować.')}</p>{/if}
		{#if totp}
			<SecondCheck bind:code bind:ready bind:busy={asking} disabled={busy} />
		{/if}
		<p class="audit"><Icon name="log" size={14} />{tr("Zapisze się w dzienniku zdarzeń: kto, co i kiedy.")}</p>
		<div class="row">
			<button type="button" onclick={() => dlg?.close()} disabled={busy}>{tr("Anuluj")}</button>
			<button class={danger ? 'danger' : 'primary'} disabled={busy || asking || (totp && !ready)}>{#if busy}<Icon name="spinner" size={16} class="spin" />{tr("Wysyłam…")}{:else}{tr(label)}{/if}</button>
		</div>
	</form>
</dialog>

<style>
	.cf { display: inline-flex; flex-direction: column; gap: 4px; max-width: 100%; }
	.why { display: inline-flex; align-items: flex-start; gap: 5px; font-size: var(--t-xs); color: var(--ink-3); max-width: 280px; line-height: 1.35; }
	.why :global(.ico) { margin-top: 2px; }
	.int { display: inline-flex; color: var(--warn-ink); }
	button.small { min-height: 32px; padding: 0 12px; font-size: var(--t-xs); }
	@media (pointer: coarse), (max-width: 640px) { button.small { min-height: 44px; } }
	dialog { border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(480px, calc(100vw - 24px)); box-shadow: var(--shadow-pop); }
	dialog.danger { border-color: var(--danger-line); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	dialog[open] { animation: rise 0.2s var(--ease); }
	header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin-bottom: 8px; }
	h2 { font-size: var(--t-lg); margin: 0; }
	h3 { font-size: var(--t-sm); margin: 12px 0 0; }
	.fx { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 9px; }
	.fx li { display: flex; gap: 10px; align-items: flex-start; }
	.fx :global(.ico) { flex: none; margin-top: 2px; color: var(--ci); }
	.know { display: flex; gap: 10px; align-items: center; min-height: 44px; margin: 0; font-weight: 400; }
	.know input { width: auto; min-height: 0; flex: none; }
	p { margin: 6px 0; color: var(--ink-2); }
	.warnline { display: flex; gap: 8px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--warn-soft); color: var(--ink); }
	.warnline :global(.ico) { color: var(--warn-ink); margin-top: 2px; }
	.audit { display: flex; gap: 6px; align-items: center; font-size: var(--t-xs); color: var(--ink-3); }
	.row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
</style>
