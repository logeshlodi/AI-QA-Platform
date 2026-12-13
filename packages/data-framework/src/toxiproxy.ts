import { z } from 'zod';

/**
 * A small client for Toxiproxy's HTTP API (https://github.com/Shopify/toxiproxy#http-api). The stack
 * routes the order service's Postgres and MongoDB connections through the proxies named in
 * infrastructure/docker/toxiproxy/toxiproxy.json, so a toxic here is a fault the service sees.
 */

export type ProxyName = 'postgres' | 'mongo' | 'payments';

export type Toxic =
  | { type: 'latency'; attributes: { latency: number; jitter?: number } }
  | { type: 'reset_peer'; attributes: { timeout: number } }
  | { type: 'timeout'; attributes: { timeout: number } };

const proxy = z.object({
  name: z.string(),
  enabled: z.boolean(),
  toxics: z.array(z.object({ name: z.string() })),
});

export class Toxiproxy {
  constructor(private readonly baseUrl: string) {}

  async isUp(): Promise<boolean> {
    try {
      return (await fetch(`${this.baseUrl}/version`)).ok;
    } catch {
      return false;
    }
  }

  async proxy(name: ProxyName) {
    const res = await fetch(`${this.baseUrl}/proxies/${name}`);
    if (!res.ok) throw new Error(`Toxiproxy has no proxy "${name}": ${res.status}`);
    return proxy.parse(await res.json());
  }

  /**
   * Adds a toxic on the way back from the database (downstream), the side a slow or failing server
   * shows. `toxicity` is the share of connections it applies to, 0 to 1.
   */
  async add(name: ProxyName, toxicName: string, toxic: Toxic, toxicity = 1): Promise<void> {
    const res = await fetch(`${this.baseUrl}/proxies/${name}/toxics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: toxicName, stream: 'downstream', toxicity, ...toxic }),
    });
    if (!res.ok) throw new Error(`Toxiproxy refused the toxic: ${res.status} ${await res.text()}`);
  }

  /** Cuts the link (`false`: every open connection closes, new ones are refused) or restores it. */
  async setEnabled(name: ProxyName, enabled: boolean): Promise<void> {
    const res = await fetch(`${this.baseUrl}/proxies/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok)
      throw new Error(`Toxiproxy could not ${enabled ? 'enable' : 'disable'} ${name}: ${res.status}`);
  }

  /** Back to a clean link: enabled, no toxics. Run after every fault, pass or fail. */
  async heal(name: ProxyName): Promise<void> {
    await this.setEnabled(name, true);
    for (const { name: toxic } of (await this.proxy(name)).toxics)
      await fetch(`${this.baseUrl}/proxies/${name}/toxics/${encodeURIComponent(toxic)}`, {
        method: 'DELETE',
      });
  }
}
