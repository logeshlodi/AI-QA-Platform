// A live event stream of one orchestrated workflow run: one event each time a step finishes.
import { config } from '@/lib/config';
import { progressStream, SSE_HEADERS, streamViewer } from '@/lib/live';
import { workflowProgress } from '@/lib/workflows';

export const dynamic = 'force-dynamic';

/** Live progress of one orchestrated run: an event each time a step finishes, and the end when the run stops. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const refused = await streamViewer();
  if (refused) return refused;
  const id = decodeURIComponent((await params).id);
  const stream = progressStream(
    {
      read: () => workflowProgress(config.data.runsDir, id),
      // No run (yet, or a bad id) and a stopped run both end the stream.
      done: (p) => !p || p.status !== 'running',
    },
    { signal: request.signal },
  );
  return new Response(stream, { headers: SSE_HEADERS });
}
