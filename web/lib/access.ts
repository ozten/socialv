// Who may see which client's videos. Nothing here touches the network.

/** The clients one person may see: a list of client folders, or "*" for all of them. */
export type Access = "*" | string[];

/** Reads VIBE_ACCESS, `email=client,email=*`. A person can appear more than once. */
export function accessFor(setting: string | undefined, emails: string[]): Access {
  const mine = new Set(emails.map((e) => e.trim().toLowerCase()));
  const clients = new Set<string>();
  for (const entry of (setting ?? "").split(",")) {
    const [email, client, extra] = entry.split("=").map((s) => s.trim());
    if (!email || !client || extra !== undefined || !mine.has(email.toLowerCase())) continue;
    if (client === "*") return "*";
    if (isClient(client)) clients.add(client);
  }
  return [...clients];
}

export function isClient(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(name);
}

/** Splits an object key into its client and file name, or null if it is not a video's key. */
export function parseKey(key: string): { client: string; name: string } | null {
  const [client, name, extra] = key.split("/");
  if (!client || !name || extra !== undefined || !isClient(client)) return null;
  return { client, name };
}

export function canSee(access: Access, key: string): boolean {
  const parsed = parseKey(key);
  return parsed !== null && (access === "*" || access.includes(parsed.client));
}

/** A Content-Disposition that saves the file under its own name, whatever is in it. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
