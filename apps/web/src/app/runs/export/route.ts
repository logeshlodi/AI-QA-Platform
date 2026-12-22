// Exports the runs list as a CSV or Excel download, with the query parameters checked by zod.
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { runsOfProduct } from '@aiqa/reporting-engine';
import { requireViewer } from '@/lib/auth';
import { loadRuns, toRunRow } from '@/lib/data';
import { CONTENT_TYPES, exportFileName, runsCsv, runsWorkbook } from '@/lib/exports';

export const dynamic = 'force-dynamic';

const Query = z.object({
  format: z.enum(['csv', 'xlsx']),
  suite: z
    .string()
    .regex(/^[a-z0-9-]+$/i)
    .optional(),
  product: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i)
    .optional(),
});

/** GET /runs/export?format=csv|xlsx[&suite=ui]: the runs list as a download, for viewers only. */
export async function GET(request: NextRequest) {
  const query = Query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  // A route handler is not a page: it checks the role itself, as every page does.
  await requireViewer(`/runs${query.success && query.data.suite ? `?suite=${query.data.suite}` : ''}`);
  if (!query.success)
    return NextResponse.json(
      { error: 'format must be csv or xlsx; suite and product, if given, a suite and a product name' },
      { status: 400 },
    );
  const { format, suite, product } = query.data;
  const rows = runsOfProduct(loadRuns(), product)
    .filter((r) => !suite || r.run.suite === suite)
    .map(toRunRow);
  const body = format === 'csv' ? runsCsv(rows) : await runsWorkbook(rows, { suite, exportedAt: new Date() });
  return new NextResponse(typeof body === 'string' ? body : new Uint8Array(body), {
    headers: {
      'Content-Type': CONTENT_TYPES[format],
      'Content-Disposition': `attachment; filename="${exportFileName(format, suite)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
