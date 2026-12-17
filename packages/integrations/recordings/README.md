# Recorded answers

One folder per service (`jira/`, `azure-boards/`, ...), added with each adapter in Sprint I1. Each
file holds one recording or a list of them, in the shape `recordingSchema` checks
(`src/replay.ts`):

```json
{
  "name": "read a story",
  "request": { "method": "GET", "path": "/rest/api/3/issue/SHOP-12" },
  "response": { "status": 200, "body": { "key": "SHOP-12" } }
}
```

Recordings are made from each vendor's published API examples, never from a real account, so they
hold no names, e-mail addresses or tokens of anyone's.
