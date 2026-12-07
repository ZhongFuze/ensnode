---
"ensindexer": minor
"@ensnode/datasources": minor
"@ensnode/ensdb-sdk": minor
---

Add mainnet ETH Registry and a Permissioned Resolver instance to the subgraph plugin, with complete known-event subscriptions and separate database tables for ENSv2 ownership, resolver selection, shared records, and name links. Keep legacy Subgraph records and ENSApi behavior unchanged.

Retain complete event history and typed resolver change logs, domain snapshots and link history. Link current state to its last applied event for auditing and historical reconstruction.
