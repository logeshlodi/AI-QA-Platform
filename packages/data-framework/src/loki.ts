/**
 * Reads the stack's central logs from Loki (sent there by Alloy, infrastructure/docker/loki/): the
 * order service's lines that contain a text, usually a request id, as parsed JSON.
 */
import { z } from 'zod';

const answer = z.object({
  data: z.object({
    result: z.array(z.object({ values: z.array(z.tuple([z.string(), z.string()])) })),
  }),
});

export class Loki {
  constructor(private readonly baseUrl: string) {}

  async isUp(): Promise<boolean> {
    return fetch(`${this.baseUrl}/ready`).then(
      (r) => r.ok,
      () => false,
    );
  }

  /** The service's log lines from the last `sinceMinutes` that contain `text`, oldest first. */
  async lines(service: string, text: string, sinceMinutes = 15): Promise<Record<string, unknown>[]> {
    const params = new URLSearchParams({
      // A LogQL line filter: |= keeps lines containing the text. The text is quoted as a Go string.
      query: `{service="${service}"} |= ${JSON.stringify(text)}`,
      start: String((Date.now() - sinceMinutes * 60_000) * 1_000_000),
      direction: 'forward',
      limit: '100',
    });
    const response = await fetch(`${this.baseUrl}/loki/api/v1/query_range?${params}`);
    if (!response.ok)
      throw new Error(`Loki.lines → ${response.status}: ${(await response.text()).slice(0, 200)}`);
    return answer
      .parse(await response.json())
      .data.result.flatMap((stream) => stream.values)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([, line]) => {
        try {
          return [JSON.parse(line) as Record<string, unknown>];
        } catch {
          return [];
        }
      });
  }
}
