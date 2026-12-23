// Is Node.js new enough? Runs before anything else, so an old Node.js gets plain words, not a syntax error.
// Keep it free of imports: they would fail in an old Node.js before the message. Exit code 1 = too old.
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
	console.error(`\nPotrzebny jest Node.js 22.13 albo nowszy (masz ${process.versions.node}).\nPobierz wersję LTS z https://nodejs.org i uruchom program jeszcze raz.\n`);
	process.exit(1);
}
