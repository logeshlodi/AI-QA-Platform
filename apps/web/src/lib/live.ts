// The live progress stream's access check, apart from the stream itself (live-stream.ts) so the
// stream can be tested without a request.
import { cookies } from 'next/headers';
import { config } from './config';
import { openSession, SESSION_COOKIE } from './session';

export {
  progressStream,
  sseFrame,
  SSE_HEADERS,
  type ProgressSource,
  type StreamOptions,
} from './live-stream';

/**
 * A stream is a page's helper, so it asks what a page asks: a signed-in viewer with the role. The
 * browser's EventSource sends the session cookie; it sends no JSON, so the API's checks do not fit.
 */
export async function streamViewer(): Promise<Response | undefined> {
  const session = await openSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return new Response('not signed in', { status: 401 });
  if (!session.roles.includes(config.auth.role)) return new Response('no access', { status: 403 });
  return undefined;
}
