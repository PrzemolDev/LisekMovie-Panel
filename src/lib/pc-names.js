// Small rules about file names shared by the server and the tests.
/** Names Windows keeps for devices, with any ending: "CON", "nul.txt". @param {string} n */
export const reservedName = (n) => /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)\s*(\..*)?$/i.test(n.trim());
/** Renaming to another disk is not possible, the file has to be copied. @param {any} e */
export const crossDevice = (e) => e?.code === 'EXDEV';
