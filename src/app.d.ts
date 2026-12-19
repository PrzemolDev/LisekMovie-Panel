declare global {
	namespace App {
		interface Locals {
			user: { id: number; name: string } | null;
			mode: 'simple' | 'advanced';
			theme: 'auto' | 'dark' | 'light';
			density: 'comfortable' | 'compact';
		}
	}
}

export {};
