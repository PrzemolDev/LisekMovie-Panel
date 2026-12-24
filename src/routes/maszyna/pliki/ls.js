// Folder contents for the dialogs of this page (choosing a folder, checking what is already in the library).
/** @param {string} dir @returns {Promise<{ entries: { dir: boolean, size: number, name: string }[], error?: string, canRead?: boolean, cut?: boolean }>} */
export const readFolder = (dir) => fetch(`/maszyna/pliki/lista?p=${encodeURIComponent(dir)}`).then((r) => r.json()).then((r) => ({ entries: r.entries ?? [], canRead: r.canRead, cut: r.cut, error: r.error ?? (r.entries ? undefined : r.message) })).catch(() => ({ entries: [], error: 'Nie udało się odczytać folderu.' }));
