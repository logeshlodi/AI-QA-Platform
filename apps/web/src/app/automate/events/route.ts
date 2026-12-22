// A live event stream of aiqa automate requests: one event each time a test case moves to its next
// stage.
import { automateProgress } from '@/lib/automate-progress';
import { config } from '@/lib/config';
import { progressStream, SSE_HEADERS, streamViewer } from '@/lib/live';

export const dynamic = 'force-dynamic';

/** Live progress of the aiqa automate requests: an event each time a case moves on, the end when none is going. */
export async function GET(request: Request) {
  const refused = await streamViewer();
  if (refused) return refused;
  const stream = progressStream(
    {
      read: () =>
        automateProgress(config.data.automateDir).map((c) => ({ id: c.id, stage: c.stage, live: c.live })),
      done: (cases) => !cases?.some((c) => c.live),
    },
    { signal: request.signal },
  );
  return new Response(stream, { headers: SSE_HEADERS });
}
