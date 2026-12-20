<!-- The frame of the sign-in and first-run pages: logo, title, optional step indicator, the form. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	/** @type {{ title: string, sub?: string, step?: number, steps?: string[], wide?: boolean, children: import('svelte').Snippet }} */
	let { title, sub, step = 0, steps = [], wide = false, children } = $props();
	const tr = useTr();
</script>

<div class="page">
	<div class="box" class:wide>
		<div class="brand"><img src="/logo.svg" alt="" width="40" height="40" /><span>{tr("LisekMovie")} <b>{tr("Panel")}</b></span></div>
		<div class="card auth">
			{#if steps.length}
				<ol class="steps" aria-label={tr("Kroki")}>
					{#each steps as s, i}
						<li class:done={i + 1 < step} class:on={i + 1 === step} aria-current={i + 1 === step ? 'step' : undefined}>
							<span class="dot">{#if i + 1 < step}<Icon name="check" size={14} stroke={3} />{:else}{tr(i + 1)}{/if}</span><span class="t">{tr(s)}</span>
						</li>
					{/each}
				</ol>
			{/if}
			<h1>{tr(title)}</h1>
			{#if sub}<p class="sub">{tr(sub)}</p>{/if}
			{@render children()}
		</div>
		<p class="foot xs"><Icon name="shield" size={13} />{tr("Połączenie i hasła zostają na serwerze panelu. Sesja wygasa sama.")}</p>
	</div>
</div>

<style>
	.page {
		min-height: 100dvh; display: grid; place-items: center; padding: 32px 16px;
		background: radial-gradient(ellipse 60% 45% at 50% 0%, color-mix(in srgb, var(--gold) 12%, transparent), transparent 70%), var(--bg);
	}
	.box { width: 100%; max-width: 440px; display: grid; gap: 18px; }
	.box.wide { max-width: 540px; }
	.brand { display: flex; align-items: center; justify-content: center; gap: 10px; font-size: var(--t-lg); font-weight: 700; }
	.brand img { filter: drop-shadow(0 0 12px color-mix(in srgb, var(--gold) 40%, transparent)); }
	.brand b { color: var(--gold-ink); }
	.auth { padding: 28px; }
	h1 { font-size: var(--t-xl); }
	.sub { color: var(--ink-2); margin: 6px 0 4px; }
	.steps { list-style: none; padding: 0; margin: 0 0 20px; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
	.steps li { display: grid; gap: 6px; justify-items: start; font-size: var(--t-xs); color: var(--ink-3); border-top: 3px solid var(--surface-3); padding-top: 8px; }
	.steps li.on { color: var(--ink); border-top-color: var(--gold); font-weight: 600; }
	.steps li.done { color: var(--ok-ink); border-top-color: var(--ok); }
	.dot { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-3); font-weight: 700; font-size: 12px; }
	.on .dot { background: var(--gold); color: var(--on-gold); }
	.done .dot { background: var(--ok-soft); color: var(--ok-ink); }
	.foot { display: flex; gap: 6px; align-items: center; justify-content: center; color: var(--ink-3); margin: 0; }
	.auth :global(form button.primary) { width: 100%; margin-top: 18px; min-height: 44px; }
	@media (max-width: 480px) { .auth { padding: 20px; } .t { display: none; } }
</style>
