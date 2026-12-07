import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { config } from './config';

/**
 * Changes the chat asked for that a viewer sent to the admins: four eyes. The viewer cannot approve
 * (only an admin can), and an admin cannot approve their own request (someone else must), so every
 * change has a requester and a different approver.
 */
export const ChangeRequest = z.object({
  id: z.string().min(1).max(100),
  tool: z.literal('quarantine_test'),
  input: z.object({ testId: z.string().min(1).max(200), reason: z.string().min(1).max(500) }),
  requestedBy: z.string(),
  requesterSub: z.string(),
  at: z.string(),
});
export type ChangeRequest = z.infer<typeof ChangeRequest>;

export function listRequests(file = config.data.requests): ChangeRequest[] {
  try {
    return z.array(ChangeRequest).parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return [];
  }
}

function save(entries: ChangeRequest[], file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`; // write then rename: a reader never sees half a file
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Adds a request; sending the same one twice keeps the first. */
export function addRequest(entry: ChangeRequest, file = config.data.requests): 'added' | 'already' {
  const entries = listRequests(file);
  if (entries.some((e) => e.id === entry.id)) return 'already';
  save([...entries, ChangeRequest.parse(entry)], file);
  return 'added';
}

/** Takes a request off the list and returns it (undefined when it was not there). */
export function takeRequest(id: string, file = config.data.requests): ChangeRequest | undefined {
  const entries = listRequests(file);
  const found = entries.find((e) => e.id === id);
  if (found)
    save(
      entries.filter((e) => e.id !== id),
      file,
    );
  return found;
}
