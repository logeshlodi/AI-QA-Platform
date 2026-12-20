'use server';
import { redirect } from 'next/navigation';
import { requireViewer } from '@/lib/auth';
import { runsOfProduct } from '@aiqa/reporting-engine';
import { loadRuns, productParam, toRunRow } from '@/lib/data';
import { CONTENT_TYPES, exportFileName, runsCsv, runsWorkbook } from '@/lib/exports';
import { exportMail, sendMail } from '@/lib/mail';

/**
 * E-mails the runs list, as CSV and as Excel, to the person signed in, and only to them: the address
 * comes from their session, never from the form. A Server Function is a POST endpoint of its own, so
 * it checks the role itself.
 */
export async function emailExport(form: FormData) {
  const raw = String(form.get('suite') ?? '');
  const suite = /^[a-z0-9-]+$/i.test(raw) ? raw : undefined;
  const product = productParam(String(form.get('product') ?? '') || undefined);
  const filters = [suite ? `suite=${suite}` : '', product ? `product=${product}` : ''].filter(Boolean);
  const back = `/runs?${filters.map((f) => `${f}&`).join('')}`;
  const session = await requireViewer(back.slice(0, -1));
  if (!session.email) redirect(`${back}emailed=no-address`);
  const rows = runsOfProduct(loadRuns(), product)
    .filter((r) => !suite || r.run.suite === suite)
    .map(toRunRow);
  let sent = true;
  try {
    await sendMail(
      exportMail({
        to: session.email,
        name: session.name,
        suite,
        runs: rows.length,
        attachments: [
          { filename: exportFileName('csv', suite), contentType: CONTENT_TYPES.csv, content: runsCsv(rows) },
          {
            filename: exportFileName('xlsx', suite),
            contentType: CONTENT_TYPES.xlsx,
            content: await runsWorkbook(rows, { suite, exportedAt: new Date() }),
          },
        ],
      }),
    );
  } catch (error) {
    // The page says it could not be sent; the reason goes to the server log, not to the person.
    console.error('emailExport: the mail server refused or did not answer:', (error as Error).message);
    sent = false;
  }
  redirect(`${back}emailed=${sent ? 'sent' : 'failed'}`);
}
