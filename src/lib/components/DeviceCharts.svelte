<script>
	import { useTr } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import Icon from './Icon.svelte';
	import Spark from './Spark.svelte';
	/** @type {{status:any, fresh?:any, history:any, gap:number, disksOnly?:boolean, range:string, fill?:boolean}} fill: the last row stretches */
	let {status,fresh=null,history,gap,disksOnly=false,range,fill=false}=$props();
	const tr=useTr();
	const val=(/** @type {any} */ n, /** @type {string} */ unit)=> n==null ? '—' : n+unit;
	const rate=(/** @type {number} */ n)=>n==null?'—':n===0?'0 B/s':bytes(n)+'/s';
	const size=(/** @type {number} */ n)=>n==null?'—':n===0?'0 B':bytes(n);
	const drives=$derived(status?.drives ?? []);
	const cards=$derived(disksOnly?[]:status?.gpus ?? []);
	const volumes=$derived(status?.disks ?? []);
	/** @type {Record<string,number>} */
	let selections=$state({});
</script>

{#snippet graph(id='', labels=[''], units=[''])}
	{@const samples=history?.[id] ?? []}
	{@const index=selections[id] ?? 0}
	{@const unit=units[index]}
	<div class="opts">
		{#each labels as label,i}
			<button class:chosen={index===i} aria-pressed={index===i} onclick={()=>selections[id]=i}>{tr(label)}</button>
		{/each}
	</div>
	{#key id+range+index}
		{#if samples.length && !samples.some((/** @type {any} */ p)=>p[index+1]!=null)}
			<span>{tr('Brak danych')}</span>
		{:else}
			<Spark points={samples.map((/** @type {any} */ p)=>({t:p[0],v:p[index+1]}))} {gap} label={labels[index]} max={unit==='%'?100:undefined} fmt={unit==='B/s'?rate:undefined} {unit}/>
		{/if}
	{/key}
{/snippet}
{#snippet pair(label='',value='')}
	<div class="pair"><span>{tr(label)}</span><strong>{value}</strong></div>
{/snippet}
{#if cards.length || drives.length || volumes.length}
<section class="section">
	<header><h2>{tr(disksOnly?'Nośniki i woluminy':'Urządzenia i woluminy')}</h2><span>{tr(range)}</span></header>
	<div class="devices" class:fill>
	{#each cards as g,i}
		{@const sample=fresh?.gpus?.find((/** @type {any} */ x)=>x.id===g.id)}
		{@const gpu=sample ? {...g,...sample} : g}
		<article class="card">
			<h3><Icon name="zap"/> GPU {i} · {g.name || g.driver || g.id}</h3>
			<div class="big">{val(gpu.busy,'%')} <span>{val(gpu.temp,'°C')} · {val(gpu.watts,' W')}</span></div>
			{@render pair('Taktowanie',val(gpu.mhz,' MHz'))}
			{@render pair('Pamięć karty',size(gpu.vramUsed)+' / '+size(gpu.vramTotal))}
			{@render pair('Kodowanie / dekodowanie',val(gpu.encode,'%')+' / '+val(gpu.decode,'%'))}
			{@render graph('gpu:'+(g.id || i),['Grafika','Temperatura','Moc','Kodowanie','Dekodowanie'],['%','°C',' W','%','%'])}
		</article>
	{/each}
	{#each drives as d}
		{@const io=fresh?.drives?.find((/** @type {any} */ x)=>x.name===d.name) ?? d}
		<article class="card">
			<h3><Icon name="disk"/> {d.name} · {d.model || (d.ssd?'SSD':'HDD')}</h3>
			<div class="big">{size(d.size)} <span>{val(d.temp,'°C')}</span></div>
			{@render pair('Odczyt / zapis',rate(io.readBps)+' / '+rate(io.writeBps))}
			<div class="pair"><span>SMART</span><strong class:fail={d.smart===false} class:pass={d.smart===true}>{tr(d.smart===false?'Zgłoszono awarię':d.smart===true?'Bez ostrzeżeń':'Brak danych')}</strong></div>
			{#if d.wear!=null}{@render pair('Zużycie NVMe',val(d.wear,'%'))}{/if}
			{#if d.hours!=null}{@render pair('Czas pracy',val(d.hours,' h'))}{/if}
			{@render graph('drive:'+(d.id || d.name),['Odczyt','Zapis','Temperatura'],['B/s','B/s','°C'])}
		</article>
	{/each}
	{#each volumes as d}
		<article class="card">
			<h3><Icon name="folder"/> {d.mount} {d.source ?? ''}</h3>
			<div class="big">{size(d.avail)} <span>{tr('wolne')}</span></div>
			{@render pair('Zajęte',size(d.used)+' / '+size(d.used+d.avail))}
			{@render graph('mount:'+d.mount,['Zajętość woluminu'],['%'])}
		</article>
	{/each}
	</div>
	<p class="small mute">{tr('Kreska oznacza brak odczytu. SMART wymaga dostępu do danych dysku. Wykresy korzystają z okresowych próbek.')}</p>
</section>
{/if}
<style>
	.devices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(345px,100%),1fr));gap:14px}
	.fill{display:flex;flex-wrap:wrap}
	.fill>article{flex:1 1 min(345px,100%)}
	article{min-width:0;display:flex;flex-direction:column;gap:8px;font-size:var(--t-sm);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
	h3{font-size:var(--t-md);margin:0}
	h3 :global(svg){color:var(--gold-ink)}
	.big,.pair{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px}
	.big{font-size:22px;font-weight:650}
	span{font-size:var(--t-sm);font-weight:400;color:var(--ink-3)}
	.opts{margin-top:auto;display:flex;flex-wrap:wrap;gap:4px;padding-top:8px}
	button{font-size:var(--t-xs);padding:0 8px;min-height:40px}
	.chosen{color:var(--gold-ink);background:var(--gold-soft);border-color:var(--gold)}
	.fail{color:var(--bad-ink)}.pass{color:var(--ok-ink)}
</style>
