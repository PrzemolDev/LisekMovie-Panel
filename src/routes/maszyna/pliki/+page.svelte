<script>
	import Files from './Files.svelte';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
</script>

<Files {data} {form} />
