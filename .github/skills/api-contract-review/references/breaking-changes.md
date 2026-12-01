# Breaking and compatible API changes

Breaking (consumers fail): removing or renaming a field, path or enum value; making a request field
required; narrowing a type (number to positive integer, string to enum); changing a status code or the
error body's shape; changing a topic name or message key.

Compatible: adding an optional request field with a default; adding a response field; adding an
endpoint; widening a type; adding an enum value consumers ignore.

For each breaking change, name a consumer (search clients, specs, pacts and
`memories/repo/domain/endpoint.jsonl`) and give the compatible alternative: keep the old field and
deprecate it, accept both shapes for a release, or version the path.
