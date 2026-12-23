declare global {
	namespace App {
		interface Locals {
			user: { id: number; name: string; role: 'viewer' | 'operator' | 'admin' } | null;
			/** Hash of the sign-in cookie: which sign-in this request belongs to. */
			sid: string | null;
			mode: 'simple' | 'advanced';
			theme: 'auto' | 'dark' | 'light';
			density: 'comfortable' | 'compact';
			look: 'modern' | 'classic';
			lang: 'pl' | 'en';
			langPref: 'auto' | 'pl' | 'en';
		}
	}
}

export {};
