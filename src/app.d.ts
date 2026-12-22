declare global {
	namespace App {
		interface Locals {
			user: { id: number; name: string; role: 'viewer' | 'operator' | 'admin' } | null;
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
