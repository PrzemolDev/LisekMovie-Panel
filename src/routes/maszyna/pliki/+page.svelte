<script>
	import { getContext } from 'svelte';
	import Classic from './Classic.svelte';
	import Files from './Files.svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
</script>

{#if modern()}<Files {data} {form} />{:else}<Classic {data} {form} />{/if}
