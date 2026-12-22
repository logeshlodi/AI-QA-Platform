// The Ask the docs route: answers one question from the knowledge index with checked citations,
// read-only.
import { chooseModel, JsonlRunLog, runRecord } from '@aiqa/ai-agents';
import { loadEnv } from '@aiqa/shared';
import { apiViewer } from '@/lib/api';
import { config } from '@/lib/config';
import { askDocs, DocsQuestion } from '@/lib/docs';

export const dynamic = 'force-dynamic';

/**
 * "Ask the docs": one question, answered from the knowledge index (Phase 10 R4) with checked [n]
 * citations, or the sources alone when no model is available. Read-only, for any signed-in viewer.
 */
export async function POST(request: Request) {
  const checked = await apiViewer(request);
  if ('response' in checked) return checked.response;
  const parsed = DocsQuestion.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success)
    return Response.json({ error: parsed.error.issues[0]?.message ?? 'bad request' }, { status: 400 });

  const env = loadEnv();
  const model = chooseModel(env);
  const started = Date.now();
  try {
    const answer = await askDocs(parsed.data, { env, indexFile: config.data.ragIndex, model });
    new JsonlRunLog(config.data.chatLog).write(
      runRecord({
        agent: 'docs',
        model: model.label,
        input: { question: parsed.data.question.slice(0, 200), by: checked.session.name },
        toolCalls: [],
        durationMs: Date.now() - started,
        source: answer.state === 'answer' ? 'model' : 'rules',
        fallbackReason: answer.state === 'answer' ? undefined : answer.reason,
        output: null,
      }),
    );
    return Response.json(answer, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return Response.json(
      { error: `The docs could not be searched: ${(error as Error).message.split('\n')[0]}` },
      { status: 500 },
    );
  }
}
