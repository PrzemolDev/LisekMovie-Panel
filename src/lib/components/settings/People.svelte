<!-- "Osoby i role": who has access, what each may do, invitations. -->
<script>
	import { enhance } from '$app/forms';
	import { useTr } from '#lib/i18n.js';
	import { ago, plural, when } from '#lib/format.js';
	import { CAN, ROLES, canDo } from '#lib/roles.js';
	import Confirm from '../Confirm.svelte';
	import Icon from '../Icon.svelte';
	import SecondCheck from '../SecondCheck.svelte';
	import Line from './Line.svelte';
	/** @type {{ data: any, form: any, at: string }} */
	let { data, form, at } = $props();
	const tr = useTr();
	const iso = (/** @type {number} */ t) => new Date(t).toISOString();
	const label = (/** @type {string} */ r) => ROLES[/** @type {keyof typeof ROLES} */ (r)]?.label ?? r;
	const users = $derived(/** @type {any[]} */ (data.people?.users ?? []));
	const admins = $derived(users.filter((u) => u.role === 'admin' && !u.disabled_at).length);
	const ROLE_KEYS = /** @type {(keyof typeof ROLES)[]} */ (Object.keys(ROLES));
	let inviting = $state(false);
	let code = $state('');
	let asking = $state(false);
	let copied = $state(false);
	/** @param {string} text */
	async function copy(text) {
		await navigator.clipboard?.writeText(text).catch(() => {});
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
	/** @param {any} u */
	const about = (u) => [
		tr(label(u.role).toLowerCase()),
		[u.keys && `${u.keys} ${tr(plural(u.keys, 'klucz dostępu', 'klucze dostępu', 'kluczy dostępu'))}`, u.pw && tr(u.totp ? 'hasło i kod z telefonu' : 'hasło')].filter(Boolean).join(', '),
		u.github_login && `GitHub: ${u.github_login}`,
		tr(u.disabled_at ? `wyłączone ${ago(iso(u.disabled_at))}` : u.id === data.user?.id ? 'aktywna teraz' : u.seen ? `ostatnio ${ago(iso(u.seen))}` : 'teraz nigdzie nie zalogowana')
	].filter(Boolean).join(', ');
</script>

<section class="card" id="osoby">
	<header><h2>{tr('Osoby')}</h2><span class="note">{#if data.people}{users.length} {tr(plural(users.length, 'osoba', 'osoby', 'osób'))}{:else}{tr('Twoja rola:')} {tr(label(data.user?.role))}{/if}</span></header>
	{#if form?.peopleError}<p class="err" role="alert">{tr(form.peopleError)}</p>{/if}
	{#if data.people}
		{#each users as u (u.id)}
			<div class="person" data-person={u.name}>
				<Line icon="user" title={u.id === data.user?.id ? `${u.name} (ty)` : u.name} text={about(u)}>
					{#if u.role === 'admin' && admins === 1 && !u.disabled_at}<span class="chip lvl-info">{tr('jedyny administrator')}</span>{/if}
					{#if u.disabled_at}<span class="chip lvl-warn">{tr('wyłączone')}</span>{/if}
					{#if u.id !== data.user?.id}
						<Confirm action="?/setRole{at}" totp label="Zmień rolę" title={`Zmień rolę: ${u.name}`} fields={{ id: String(u.id) }} text="Zmiana działa od razu, także na otwartych stronach tej osoby.">
							{#snippet extra()}
								<fieldset>
									<legend>{tr('Nowa rola')}</legend>
									{#each ROLE_KEYS as r}<label><input type="radio" name="role" value={r} checked={r === u.role} /><span><b>{tr(ROLES[r].label)}</b> {tr(ROLES[r].text)}</span></label>{/each}
								</fieldset>
							{/snippet}
						</Confirm>
						{#if u.disabled_at}
							<Confirm action="?/setDisabled{at}" totp label="Włącz konto" title={`Włącz konto: ${u.name}`} fields={{ id: String(u.id), on: '1' }} text="Ta osoba znowu zaloguje się swoim hasłem albo kluczem." />
						{:else}
							{#if u.seen}<form method="POST" action="?/signOutUser{at}" use:enhance><input type="hidden" name="id" value={u.id} /><button>{tr('Wyloguj')}</button></form>{/if}
							<Confirm action="?/setDisabled{at}" totp label="Wyłącz konto" title={`Wyłącz konto: ${u.name}`} fields={{ id: String(u.id), on: '0' }} effects={[['lock', 'Ta osoba zostanie od razu wylogowana i nie zaloguje się ponownie.'], ['ok', 'Konto, hasło i klucze zostają. Włączysz je z powrotem jednym kliknięciem.', 'ok']]} />
						{/if}
						<Confirm action="?/removeUser{at}" danger totp label="Usuń" title={`Usuń konto: ${u.name}`} fields={{ id: String(u.id) }} effects={[['trash', 'Konto, hasło i klucze tej osoby znikną. Tego nie da się cofnąć.', 'bad'], ['lock', 'Zostanie od razu wylogowana. Żeby wróciła, trzeba ją zaprosić od nowa.'], ['log', 'To, co zrobiła, zostaje w dzienniku zdarzeń.', 'ok']]} />
					{/if}
				</Line>
			</div>
		{/each}
		{#if form?.peopleOk}<p class="ok" role="status">{tr(form.peopleOk)}</p>{/if}

		{#if form?.inviteCode}
			<div class="card invited">
				<p>{tr('Zaproszenie dla roli')} <b>{tr(form.inviteRole)}</b>{tr('. Przekaż tej osobie kod (działa raz, przez 48 godzin):')}</p>
				<div class="invl">
					<div class="qr" aria-label={tr('Kod QR z linkiem zaproszenia')}>{@html form.inviteQr}</div>
					<div>
						<p class="small">{tr('Najprościej: wyślij link albo pokaż kod QR do zeskanowania telefonem. Kod jest już w linku.')}</p>
						<p class="lnk mono small">{form.inviteLink}</p>
						<button onclick={() => copy(form.inviteLink)}><Icon name={copied ? 'check' : 'copy'} size={15} />{tr(copied ? 'Skopiowano' : 'Kopiuj link')}</button>
						<p class="small mute">{tr('Albo sam kod:')} <b class="mono">{form.inviteCode}</b></p>
					</div>
				</div>
				<p class="small">{tr('Ta osoba otwiera link, wpisuje nazwę i wybiera klucz dostępu albo hasło z 2FA. Link i kod pokazujemy tylko teraz.')}</p>
				<p class="xs mute">{tr('Link prowadzi pod ten sam adres, pod którym masz otwarty panel. Jeśli wysyłasz go komuś spoza tego komputera, otwórz panel pod adresem, który ta osoba zna (np. adres w sieci domowej albo HTTPS).')}</p>
			</div>
		{/if}
		{#if inviting}
			<form method="POST" action="?/invite{at}" use:enhance={() => async ({ result, update }) => { await update({ reset: false }); code = ''; if (result.type === 'success') inviting = false; }} class="invite">
				<label for="inv-role">{tr('Zaproś osobę z rolą')}</label>
				<select id="inv-role" name="role">{#each ROLE_KEYS as r}<option value={r} selected={r === 'viewer'}>{tr(ROLES[r].label)}</option>{/each}</select>
				<SecondCheck bind:code bind:busy={asking} />
				{#if form?.inviteError}<p class="err" role="alert">{tr(form.inviteError)}</p>{/if}
				<div class="row"><button class="primary" disabled={asking}>{tr('Utwórz zaproszenie')}</button><button type="button" onclick={() => (inviting = false)}>{tr('Anuluj')}</button></div>
			</form>
		{:else}
			<div class="row"><button class="primary" onclick={() => (inviting = true)}>{tr('Zaproś osobę')}</button><span class="note">{tr('Link z kodem QR, działa raz, przez 48 godzin.')}</span></div>
		{/if}
		{#each data.people.invites as i (i.id)}
			<Line icon="mail" title={`Zaproszenie: ${label(i.role)}`} text={`od ${i.created_by}, wygasa ${when(iso(i.expires_at))}`}>
				<form method="POST" action="?/revokeInvite{at}" use:enhance><input type="hidden" name="id" value={i.id} /><button>{tr('Anuluj zaproszenie')}</button></form>
			</Line>
		{/each}
	{:else}
		<p class="mute">{tr('Osobami i rolami zarządza administrator panelu.')}</p>
	{/if}
</section>

<section class="card">
	<header><h2>{tr('Co wolno w każdej roli')}</h2><span class="note">{tr('„z kodem” znaczy: trzeba potwierdzić kluczem albo kodem 2FA')}</span></header>
	<div class="scroll">
		<table>
			<thead><tr><th>{tr('Co')}</th>{#each ROLE_KEYS as r}<th>{tr(ROLES[r].label)}</th>{/each}</tr></thead>
			<tbody>
				{#each CAN as c}
					<tr><td>{tr(c.label)}</td>{#each ROLE_KEYS as r}<td>{#if canDo(r, c.need)}<b>{tr('tak')}</b>{#if c.code}<span class="code">{tr('z kodem')}</span>{/if}{:else}<span class="no">{tr('nie')}</span>{/if}</td>{/each}</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	header { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
	h2 { margin: 0; font-size: var(--t-lg); }
	.note { color: var(--ink-3); font-size: var(--t-sm); }
	.ok { color: var(--ok-ink); }
	.row { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 14px 0; }
	button { margin: 0; }
	fieldset { display: grid; gap: 4px; border: 0; margin: 8px 0; padding: 0; }
	legend { font-weight: 600; padding: 0; }
	fieldset label { display: flex; gap: 10px; align-items: flex-start; min-height: 44px; padding: 8px 0; margin: 0; font-weight: 400; color: var(--ink-2); }
	fieldset input { width: auto; min-height: 0; flex: none; margin-top: 4px; }
	fieldset b { color: var(--ink); }
	.invite { display: grid; gap: 8px; max-width: 360px; margin: 14px 0; }
	.invite label { margin: 0; font-weight: 600; }
	.invited { margin: 14px 0; border-color: var(--gold); }
	.invl { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; margin: 10px 0; }
	.invl > div:last-child { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
	.qr { background: #fff; padding: 8px; border-radius: var(--radius); width: 176px; flex: none; }
	.qr :global(svg) { display: block; }
	.lnk { overflow-wrap: anywhere; margin: 0; }
	.scroll { overflow-x: auto; }
	table { width: 100%; }
	td b { color: var(--ok-ink); }
	.no, td .code { color: var(--ink-3); }
	td .code { margin-left: 0.35em; }
</style>
