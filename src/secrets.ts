// Sign-ins live in Windows Credential Manager, never in a file: this project
// folder is synced by OneDrive.
export interface Secrets {
  gmail: { user: string; pass: string };
  resend: { user: string; key: string };
  ebay: { id: string; secret: string };
  stockx: { id: string; secret: string; key: string; refresh: string };
}
const service = 'Deal Watcher';
export async function saved<K extends keyof Secrets>(name: K): Promise<Secrets[K] | undefined> {
  const value = await Bun.secrets.get({ service, name });
  return value ? (JSON.parse(value) as Secrets[K]) : undefined;
}
export const save = <K extends keyof Secrets>(name: K, value: Secrets[K]) => Bun.secrets.set({ service, name, value: JSON.stringify(value) });
