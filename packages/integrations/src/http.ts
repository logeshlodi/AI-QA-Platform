import { AppError } from '@aiqa/shared';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import { isLocalHost, type ServiceSettings } from './settings';

/**
 * The one way an integration talks to a service. Three rules hold for every request:
 *
 * 1. Only the hosts the settings name can be reached; any other host is refused before anything is
 *    sent or printed.
 * 2. A request that changes something (anything but GET) is a dry run unless the caller says send:
 *    it comes back as the request that would have gone, with every secret masked.
 * 3. Every answer is checked with zod, so a changed API fails with the service's name, not later.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface IntegrationRequest {
  method: HttpMethod;
  /** A path on the service's base URL (`/rest/api/3/issue`), or a full URL on an allowed host. */
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  /** Files sent as multipart/form-data instead of a JSON body (Jira's attachments). */
  files?: { field: string; fileName: string; contentType: string; path: string }[];
  /** A POST that only reads (a GraphQL query, a sign-in): sent like a GET, never a dry run. */
  readOnly?: boolean;
  /** One file sent as the raw body (Azure Boards' attachment upload). */
  upload?: { fileName: string; contentType: string; path: string };
}

/** A request as it would be sent, secrets masked: what a dry run prints. */
export interface PlannedRequest {
  service: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  /** The files a multipart request would send, by name. */
  files?: string[];
  /** Requests that would follow this one (attachments, a link), when an adapter knows them. */
  followedBy?: PlannedRequest[];
}

export type Outcome<T> = { sent: false; request: PlannedRequest } | { sent: true; status: number; data: T };

/** A request to a host no integration is configured for. */
export class HostNotAllowedError extends AppError {
  constructor(
    readonly host: string,
    allowed: readonly string[],
  ) {
    super(
      `Refused a request to ${host}: only configured hosts can be reached (${allowed.join(', ') || 'none configured'}).`,
    );
  }
}

/** The service answered with an error status, or with something the schema does not accept. */
export class IntegrationHttpError extends AppError {
  constructor(
    readonly service: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const MASK = '***';
const SECRET_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-api-key']);

export interface ClientOptions {
  /** Hosts (with port) that may be reached: `allowedHosts(integrationSettings())`. */
  allowedHosts: readonly string[];
  /** true sends writes; false (the default) returns them as dry runs. Reads are always sent. */
  send?: boolean;
  /** Milliseconds before a request is abandoned. */
  timeoutMs?: number;
  /** For tests: a stand-in for the global fetch. */
  fetch?: typeof fetch;
}

/** Replaces every secret in a string; longest first, so a token inside another is still hidden. */
export function maskText(text: string, secrets: readonly string[]): string {
  return [...secrets]
    .filter((s) => s.length >= 4)
    .sort((a, b) => b.length - a.length)
    .reduce((out, secret) => out.split(secret).join(MASK), text);
}

function maskValue(value: unknown, secrets: readonly string[]): unknown {
  if (value === undefined) return undefined;
  return JSON.parse(maskText(JSON.stringify(value), secrets));
}

export class IntegrationClient {
  private readonly allowed: readonly string[];

  constructor(
    private readonly service: ServiceSettings,
    private readonly options: ClientOptions,
  ) {
    this.allowed = options.allowedHosts;
  }

  /** The full URL of a request, refused unless its host is allowed and it uses HTTPS (or is local). */
  url(request: Pick<IntegrationRequest, 'path' | 'query'>): URL {
    const base = this.service.baseUrl;
    const url = /^https?:\/\//.test(request.path)
      ? new URL(request.path)
      : new URL(base.pathname.replace(/\/$/, '') + request.path, base);
    for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value);
    if (!this.allowed.includes(url.host)) throw new HostNotAllowedError(url.host, this.allowed);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname)))
      throw new HostNotAllowedError(`${url.protocol}//${url.host}`, this.allowed);
    return url;
  }

  /** The request with the service's headers added and every secret masked. */
  plan(request: IntegrationRequest): PlannedRequest {
    const url = this.url(request);
    const headers = this.headers(request);
    const secrets = this.service.secrets;
    return {
      service: this.service.name,
      method: request.method,
      url: maskText(url.toString(), secrets),
      headers: Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [
          k,
          SECRET_HEADERS.has(k.toLowerCase()) ? MASK : maskText(v, secrets),
        ]),
      ),
      ...(request.body === undefined ? {} : { body: maskValue(request.body, secrets) }),
      ...(request.files ? { files: request.files.map((f) => f.fileName) } : {}),
      ...(request.upload ? { files: [request.upload.fileName] } : {}),
    };
  }

  /** Sends a read, or a write when send is on; otherwise returns the write as a dry run. */
  async request<S extends z.ZodType>(request: IntegrationRequest, schema: S): Promise<Outcome<z.output<S>>> {
    const url = this.url(request);
    if (request.method !== 'GET' && !request.readOnly && !this.options.send)
      return { sent: false, request: this.plan(request) };

    const doFetch = this.options.fetch ?? fetch;
    const response = await doFetch(url, {
      method: request.method,
      headers: this.headers(request),
      body: await requestBody(request),
      redirect: 'manual',
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 30_000),
    });
    const text = await response.text();
    const where = `${this.service.name}: ${request.method} ${maskText(url.pathname, this.service.secrets)}`;
    if (!response.ok) {
      const detail = maskText(text.slice(0, 300), this.service.secrets);
      throw new IntegrationHttpError(
        this.service.name,
        response.status,
        `${where} answered ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }
    let body: unknown = text;
    if (text && (response.headers.get('content-type') ?? '').includes('json')) body = JSON.parse(text);
    else if (!text) body = undefined;
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
      throw new IntegrationHttpError(
        this.service.name,
        response.status,
        `${where} answered in a shape this adapter does not know:\n  ${issues.join('\n  ')}`,
      );
    }
    return { sent: true, status: response.status, data: parsed.data };
  }

  private headers(request: IntegrationRequest): Record<string, string> {
    return {
      accept: 'application/json',
      // A multipart body sets its own content type, with the boundary.
      ...(request.body === undefined || request.files ? {} : { 'content-type': 'application/json' }),
      ...(request.upload ? { 'content-type': request.upload.contentType } : {}),
      ...this.service.headers,
      ...request.headers,
    };
  }
}

async function requestBody(request: IntegrationRequest): Promise<BodyInit | undefined> {
  if (request.files) return formData(request.files);
  if (request.upload) return new Uint8Array(await readFile(path.resolve(request.upload.path)));
  return request.body === undefined ? undefined : JSON.stringify(request.body);
}

async function formData(files: NonNullable<IntegrationRequest['files']>): Promise<FormData> {
  const form = new FormData();
  for (const file of files) {
    const bytes = await readFile(path.resolve(file.path));
    form.append(file.field, new Blob([bytes], { type: file.contentType }), file.fileName);
  }
  return form;
}

/** What a dry run prints: the request, secrets masked, and how to send it. */
export function formatDryRun(request: PlannedRequest): string {
  const following = (request.followedBy ?? []).flatMap((next) => [
    '',
    'Then:',
    ...describe(next).map((line) => `  ${line}`),
  ]);
  return [
    `Dry run, nothing sent to ${request.service} (add --send to send it):`,
    ...describe(request),
    ...following,
  ].join('\n');
}

function describe(request: Omit<PlannedRequest, 'followedBy'>): string[] {
  const headers = Object.entries(request.headers).map(([k, v]) => `${k}: ${v}`);
  const body = request.body === undefined ? [] : ['', JSON.stringify(request.body, null, 2)];
  const files = request.files?.length ? ['', `Files: ${request.files.join(', ')}`] : [];
  return [`${request.method} ${request.url}`, ...headers, ...body, ...files];
}
