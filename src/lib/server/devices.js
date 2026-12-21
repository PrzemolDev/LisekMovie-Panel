import { RANGES } from './metrics.js';

/** @param {any} s */
export function machine(s) {
	return s?.machineKey || s?.hostname || '';
}

/** Boot partitions (/boot, /boot/efi, /efi). @param {string} mount */
export const isBoot = (mount) => /^\/(boot|efi)(\/|$)/.test(String(mount));

/** Keep device history when the same machine gets another key. @param {import('node:sqlite').DatabaseSync} db @param {string} from @param {string} to */
export function renameHost(db, from, to) {
	if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='device_metrics'").get()) return;
	db.prepare('UPDATE OR IGNORE device_metrics SET host=? WHERE host=?').run(to, from);
}

/** @param {any} s */
export function deviceRows(s) {
	return [
		...(s.gpus ?? []).map((/** @type {any} */ g, /** @type {number} */ i) =>
			['gpu:'+(g.id || i), g.busy, g.temp, g.watts, g.encode, g.decode]),
		...(s.drives ?? []).map((/** @type {any} */ d) =>
			['drive:'+(d.id || d.name), d.readBps, d.writeBps, d.temp]),
		...(s.disks ?? []).map((/** @type {any} */ d) =>
			['mount:'+d.mount, d.used + d.avail ? d.used*100/(d.used+d.avail) : null, d.used])
	];
}

/** Latest sample per five minutes / hour. @param {import('node:sqlite').DatabaseSync} db @param {any} s @param {number} now */
export function recordDevices(db,s,now) {
	db.exec(`CREATE TABLE IF NOT EXISTS device_metrics (
		host TEXT, step INTEGER, t INTEGER, device TEXT, a REAL,b REAL,c REAL,d REAL,e REAL,
		PRIMARY KEY(host,step,t,device)) WITHOUT ROWID;
		CREATE INDEX IF NOT EXISTS device_expiry ON device_metrics(step,t)`);
	const put=db.prepare('INSERT OR REPLACE INTO device_metrics VALUES (?,?,?,?,?,?,?,?,?)');
	const expire=db.prepare('DELETE FROM device_metrics WHERE step=? AND t<?');
	const rows=deviceRows(s);
	db.exec('SAVEPOINT device_sample');
	try {
		for(const step of [5,60]){
			const t=Math.floor(now/(step*60000))*step*60000;
			for(const [id,...values] of rows){
				put.run(machine(s),step,t,id,...Array.from({length:5},(_,i)=>Number.isFinite(values[i]) ? values[i] : null));
			}
			expire.run(step, now-(step===5?9:400)*864e5);
		}
		db.exec('RELEASE device_sample');
	} catch(e) {
		db.exec('ROLLBACK TO device_sample; RELEASE device_sample');
		throw e;
	}
}

/** @param {import('node:sqlite').DatabaseSync} db @param {any} s @param {string} range @param {number} [now] */
export function deviceHistory(db,s,range,now=Date.now()) {
	if(!s || !db.prepare("SELECT 1 FROM sqlite_master WHERE name='device_metrics'").get())return {};
	const r=RANGES[/** @type {keyof typeof RANGES} */(range)] || RANGES['24h'];
	const step=r.ms<=7*864e5?5:60;
	const rows=/** @type {any[]} */(db.prepare(`SELECT device, (t / ?) * ? AS t, avg(a) a, avg(b) b, avg(c) c, avg(d) d, avg(e) e
		FROM device_metrics WHERE host=? AND step=? AND t>=? GROUP BY device,(t / ?) ORDER BY t`)
		.all(r.point,r.point,machine(s),step,now-r.ms,r.point));
	/** @type {Record<string, any[]>} */
	const out={};
	for(const {device,t,a,b,c,d,e} of rows) (out[device]??=[]).push([t,a,b,c,d,e]);
	return out;
}
