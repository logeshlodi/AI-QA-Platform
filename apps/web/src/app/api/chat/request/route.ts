// Sends a change a viewer's chat asked for to the admins, checking the token was sealed for this
// viewer's session.
import { JsonlRunLog, runRecord } from '@aiqa/ai-agents';
import { z } from 'zod';
import { apiViewer } from '@/lib/api';
import type { PendingWrite } from '@/lib/chat/protocol';
import { QuarantineInput } from '@/lib/chat/tools';
import { config } from '@/lib/config';
import { addRequest } from '@/lib/requests';
import { unseal } from '@/lib/session';
import { readSettings } from '@/lib/settings';

export const dynamic = 'force-dynamic';

const SendRequest = z.object({ token: z.string().min(20).max(8000) });

/**
 * A viewer sends a change their chat asked for to the admins, who decide in the admin area. The token
 * must be sealed for this session, so nobody can send a change on someone else's behalf.
 */
export async function POST(request: Request) {
  const checked = await apiViewer(request);
  if ('response' in checked) return checked.response;
  const { session } = checked;
  const parsed = SendRequest.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: 'bad request' }, { status: 400 });
  const pending = await unseal<PendingWrite>(parsed.data.token);
  if (!pending || pending.sub !== session.sub)
    return Response.json({ error: 'This request expired or belongs to another session.' }, { status: 400 });
  if (!readSettings().chatWritesEnabled)
    return Response.json({
      state: 'failed',
      result: 'changes from the chat are switched off in the admin area',
    });
  const input = QuarantineInput.safeParse(pending.input);
  if (pending.tool !== 'quarantine_test' || !input.success)
    return Response.json({ state: 'failed', result: 'the request was not a valid test id and reason' });
  addRequest({
    id: pending.approvalId,
    tool: 'quarantine_test',
    input: input.data,
    requestedBy: session.name,
    requesterSub: session.sub,
    at: new Date().toISOString(),
  });
  new JsonlRunLog(config.data.chatLog).write(
    runRecord({
      agent: 'chat-request',
      model: 'n/a',
      input: { tool: pending.tool, input: input.data, by: session.name },
      toolCalls: [],
      durationMs: 0,
      source: 'rules',
      output: { sent: true },
    }),
  );
  return Response.json({ state: 'sent', result: 'an admin will approve or refuse it in the admin area' });
}
