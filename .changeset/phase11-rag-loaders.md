---
'@aiqa/rag-engine': minor
'@aiqa/cli': minor
---

The knowledge index reads PDFs, Word documents and HTML pages put in `docs/library/` (git-ignored):
each becomes Markdown with its headings (a PDF one section per page), is marked untrusted, and is
searchable with `--source library`. A file a loader cannot read is skipped with the reason. The
default index is unchanged.
