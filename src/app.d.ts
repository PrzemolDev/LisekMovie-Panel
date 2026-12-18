declare global {
	namespace App {
		interface Locals {
			user: { id: number; name: string } | null;
			mode: 'simple' | 'advanced';
		}
	}
}

export {};
