'use server';
import { requireViewer } from '@/lib/auth';
import { type PasteResult, readPaste } from '@/lib/automate';

/**
 * Reads a pasted test case back to the person who pasted it. A Server Function is a POST endpoint of
 * its own, so it checks the viewer itself; it writes nothing, so any viewer may use it.
 */
export async function readPastedTestCase(_previous: PasteResult, form: FormData): Promise<PasteResult> {
  await requireViewer('/automate');
  const text = form.get('text');
  const format = form.get('format');
  return readPaste({
    // A file sent in place of text is refused by the schema as text it cannot read, so only strings pass.
    text: typeof text === 'string' ? text : '',
    format: typeof format === 'string' ? format : 'auto',
  });
}
