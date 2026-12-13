/**
 * The transactional outbox. Deciding an order and announcing it were two steps: commit to Postgres,
 * then publish to Kafka and RabbitMQ. If the service stopped between them, the announcement was lost
 * for good, because the redelivered message is then a duplicate and announces nothing. Now each
 * announcement is a row written in the order's own transaction (db.ts saveOrder), and this relay
 * sends the rows afterwards:
 *
 *   kafka, rabbit   the order's events; tried until they go (our own infrastructure)
 *   payment-void    the saga's compensation: undo the payment of an order that was then rejected
 *
 * At-least-once: a row can be sent twice (sent, then the relay stopped before marking it), so readers
 * deduplicate on the order id, as the event contracts say. Kafka and RabbitMQ rows go out one after
 * another in id order, so one order's events never overtake another's. A stopped relay leaves its rows
 * claimed for 30 s; then another relay (another replica) takes them.
 *
 * The relay talks to an OutboxStore: Postgres in the service, an in-memory one in the component tests,
 * so both run the same relay code.
 */
import type pg from 'pg';

export type OutboxKind = 'kafka' | 'rabbit' | 'payment-void';

export interface OutboxEntry {
  kind: OutboxKind;
  payload: unknown;
  /** Trace context and request id, so what the relay sends joins the order's trace. */
  headers: Record<string, string>;
}

export interface OutboxRow extends OutboxEntry {
  id: number;
  /** Attempts so far, this one included. */
  attempts: number;
}

export interface OutboxStore {
  /** Marks up to `limit` due rows as taken for a while and returns them, oldest first. */
  claim(limit: number): Promise<OutboxRow[]>;
  sent(id: number): Promise<void>;
  /** A failed attempt: try again after `retryInMs`, or give the row up when it is undefined. */
  failed(id: number, error: string, retryInMs: number | undefined): Promise<void>;
  /** Hands claims back untried (this attempt does not count). */
  release(ids: number[]): Promise<void>;
}

/**
 * Writes entries inside the caller's transaction (the client that ran BEGIN), in one statement: under
 * a slow database each round trip inside the order's transaction counts (the chaos spec's 150 ms lag).
 */
export async function enqueue(client: Pick<pg.PoolClient, 'query'>, entries: OutboxEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const values = entries.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(', ');
  await client.query(
    `INSERT INTO outbox (kind, payload, headers) VALUES ${values}`,
    entries.flatMap((e) => [e.kind, JSON.stringify(e.payload), JSON.stringify(e.headers)]),
  );
}

export function postgresOutboxStore(pool: Pick<pg.Pool, 'query'>): OutboxStore {
  return {
    async claim(limit) {
      const rows = await pool.query(
        `UPDATE outbox SET claimed_until = now() + interval '30 seconds', attempts = attempts + 1
         WHERE id IN (
           SELECT id FROM outbox
           WHERE sent_at IS NULL AND failed_at IS NULL AND next_attempt_at <= now()
             AND (claimed_until IS NULL OR claimed_until < now())
           ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
         RETURNING id, kind, payload, headers, attempts`,
        [limit],
      );
      return rows.rows
        .map((r) => ({
          id: Number(r.id),
          kind: r.kind,
          payload: r.payload,
          headers: r.headers,
          attempts: r.attempts,
        }))
        .sort((a, b) => a.id - b.id);
    },
    async sent(id) {
      await pool.query(
        'UPDATE outbox SET sent_at = now(), claimed_until = NULL, last_error = NULL WHERE id = $1',
        [id],
      );
    },
    async failed(id, error, retryInMs) {
      if (retryInMs === undefined)
        await pool.query(
          'UPDATE outbox SET failed_at = now(), claimed_until = NULL, last_error = $2 WHERE id = $1',
          [id, error],
        );
      else
        await pool.query(
          `UPDATE outbox SET next_attempt_at = now() + ($3 || ' milliseconds')::interval, claimed_until = NULL, last_error = $2
           WHERE id = $1`,
          [id, error, String(retryInMs)],
        );
    },
    async release(ids) {
      if (ids.length)
        await pool.query(
          'UPDATE outbox SET claimed_until = NULL, attempts = attempts - 1 WHERE id = ANY($1::bigint[])',
          [ids],
        );
    },
  };
}

/** An outbox in memory, with the same rules, for the component tests. */
export class MemoryOutboxStore implements OutboxStore {
  readonly rows: (OutboxRow & {
    sent: boolean;
    givenUp: boolean;
    dueAt: number;
    claimed: boolean;
    lastError?: string;
  })[] = [];
  private nextId = 1;
  constructor(private readonly now: () => number = Date.now) {}

  add(entries: OutboxEntry[]): void {
    for (const e of entries)
      this.rows.push({
        ...e,
        id: this.nextId++,
        attempts: 0,
        sent: false,
        givenUp: false,
        dueAt: 0,
        claimed: false,
      });
  }

  get pending() {
    return this.rows.filter((r) => !r.sent && !r.givenUp);
  }

  async claim(limit: number) {
    type Row = (typeof this.rows)[number];
    const open = (r: Row) => !r.sent && !r.givenUp;
    const isEvent = (r: Row) => r.kind !== 'payment-void';
    // The Postgres store's rule: an event waits behind an earlier event that is waiting or in flight.
    const blocked = (r: Row) =>
      isEvent(r) &&
      this.rows.some((e) => isEvent(e) && e.id < r.id && open(e) && (e.dueAt > this.now() || e.claimed));
    const due = this.rows
      .filter((r) => open(r) && !r.claimed && r.dueAt <= this.now() && !blocked(r))
      .slice(0, limit);
    for (const r of due) {
      r.claimed = true;
      r.attempts++;
    }
    return due.map(({ id, kind, payload, headers, attempts }) => ({ id, kind, payload, headers, attempts }));
  }
  async sent(id: number) {
    Object.assign(this.row(id), { sent: true, claimed: false });
  }
  async failed(id: number, error: string, retryInMs: number | undefined) {
    const r = this.row(id);
    r.claimed = false;
    r.lastError = error;
    if (retryInMs === undefined) r.givenUp = true;
    else r.dueAt = this.now() + retryInMs;
  }
  async release(ids: number[]) {
    for (const id of ids)
      Object.assign(this.row(id), { claimed: false, attempts: this.row(id).attempts - 1 });
  }
  private row(id: number) {
    return this.rows.find((r) => r.id === id)!;
  }
}

export type Handler = (row: OutboxRow) => Promise<void>;

export interface RelayOptions {
  handlers: Record<OutboxKind, Handler>;
  /** Attempts before a row is given up. Kafka and RabbitMQ rows are never given up. */
  maxAttempts?: Partial<Record<OutboxKind, number>>;
  /** Pause before the next attempt; by default 1 s, 2 s, 4 s ... up to 5 minutes. */
  backoffMs?: (attempt: number) => number;
  batchSize?: number;
  onSent?: (row: OutboxRow) => void;
  onFailed?: (row: OutboxRow, error: Error, givenUp: boolean) => void;
}

const DEFAULT_MAX: Record<OutboxKind, number> = {
  kafka: Number.POSITIVE_INFINITY,
  rabbit: Number.POSITIVE_INFINITY,
  'payment-void': 10,
};

/** Kafka and RabbitMQ share one lane (strictly in id order); payment voids have their own. */
const lane = (kind: OutboxKind) => (kind === 'payment-void' ? 'payments' : 'events');

export class OutboxRelay {
  private running: Promise<void> | undefined;
  private again = false;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly store: OutboxStore,
    private readonly options: RelayOptions,
  ) {}

  /** Sends what is due now; called right after an order commits, so events do not wait for the timer. */
  kick(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.drain()
      .catch(() => undefined) // the store is down (Postgres restarting): the next sweep tries again
      .finally(() => {
        this.running = undefined;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  /** Also sweeps every `intervalMs`, for retries that fall due and rows a stopped relay left. */
  start(intervalMs = 1000): void {
    this.timer = setInterval(() => this.kick(), intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Until a batch comes back short: a burst of orders leaves as fast as it can. */
  async drain(): Promise<void> {
    const size = this.options.batchSize ?? 100;
    while (!this.stopped && (await this.runOnce()) === size);
  }

  /** One batch: claim what is due, send it lane by lane, record each result. Returns how many rows were claimed. */
  async runOnce(): Promise<number> {
    const rows = await this.store.claim(this.options.batchSize ?? 100);
    const lanes = new Map<string, OutboxRow[]>();
    for (const row of rows) lanes.set(lane(row.kind), [...(lanes.get(lane(row.kind)) ?? []), row]);
    await Promise.all([...lanes.values()].map((laneRows) => this.sendInOrder(laneRows)));
    return rows.length;
  }

  private async sendInOrder(rows: OutboxRow[]): Promise<void> {
    for (const [i, row] of rows.entries()) {
      try {
        await this.options.handlers[row.kind](row);
        await this.store.sent(row.id);
        this.options.onSent?.(row);
      } catch (error) {
        const max = this.options.maxAttempts?.[row.kind] ?? DEFAULT_MAX[row.kind];
        const givenUp = row.attempts >= max;
        const pause = (this.options.backoffMs ?? ((n) => Math.min(1000 * 2 ** (n - 1), 300_000)))(
          row.attempts,
        );
        await this.store.failed(row.id, (error as Error).message, givenUp ? undefined : pause);
        this.options.onFailed?.(row, error as Error, givenUp);
        // Kafka or RabbitMQ is down: the rest of the lane would fail the same way and must keep its
        // order, so their claims go back untried for the next sweep.
        if (lane(row.kind) === 'events') {
          await this.store.release(rows.slice(i + 1).map((r) => r.id));
          return;
        }
      }
    }
  }
}
