'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { JsonlRunLog, runRecord } from '@aiqa/ai-agents';
import { requireAdmin } from '@/lib/auth';
import { config } from '@/lib/config';
import { addQuarantine, removeQuarantine } from '@/lib/quarantine';
import { type ChangeRequest, listRequests, takeRequest } from '@/lib/requests';
import { readSettings, SettingsSchema, writeSettings } from '@/lib/settings';

/**
 * Server Functions are POST endpoints of their own: each checks the admin role itself, not only the
 * page that shows the form (a proxy matcher does not cover them).
 */
export async function saveSettings(form: FormData) {
  await requireAdmin('/admin');
  const parsed = SettingsSchema.safeParse({
    chatMaxSteps: form.get('chatMaxSteps'),
    chatTimeoutSec: form.get('chatTimeoutSec'),
    chatWritesEnabled: form.get('chatWritesEnabled') === 'on',
  });
  if (!parsed.success) redirect('/admin?saved=invalid');
  writeSettings(parsed.data);
  revalidatePath('/admin');
  redirect('/admin?saved=settings');
}

export async function releaseTest(form: FormData) {
  await requireAdmin('/admin');
  const testId = String(form.get('testId') ?? '');
  removeQuarantine(testId);
  revalidatePath('/admin');
  redirect('/admin?saved=released');
}

/**
 * Approves a change a viewer sent from the chat. Four eyes: the approver must be someone other than
 * the requester, and changes from the chat must still be switched on.
 */
export async function approveRequest(form: FormData) {
  const session = await requireAdmin('/admin');
  const id = String(form.get('requestId') ?? '');
  const request = listRequests().find((r) => r.id === id);
  if (!request) redirect('/admin?saved=request-gone');
  if (request.requesterSub === session.sub) redirect('/admin?saved=own-request');
  if (!readSettings().chatWritesEnabled) redirect('/admin?saved=writes-off');
  takeRequest(id);
  addQuarantine({
    ...request.input,
    requestedBy: request.requestedBy,
    approvedBy: session.name,
    at: new Date().toISOString(),
  });
  logDecision(request, session.name, true);
  revalidatePath('/admin');
  redirect('/admin?saved=approved');
}

export async function refuseRequest(form: FormData) {
  const session = await requireAdmin('/admin');
  const request = takeRequest(String(form.get('requestId') ?? ''));
  if (request) logDecision(request, session.name, false);
  revalidatePath('/admin');
  redirect('/admin?saved=refused');
}

function logDecision(request: ChangeRequest, by: string, approved: boolean) {
  new JsonlRunLog(config.data.chatLog).write(
    runRecord({
      agent: 'chat-approval',
      model: 'n/a',
      input: { tool: request.tool, input: request.input, by, requestedBy: request.requestedBy },
      toolCalls: [
        { tool: request.tool, input: request.input, status: approved ? 'ok' : 'denied', durationMs: 0 },
      ],
      durationMs: 0,
      source: 'rules',
      fallbackReason: approved ? undefined : 'refused by an admin',
      output: { approved },
    }),
  );
}
