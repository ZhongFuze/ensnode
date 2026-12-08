# Mainnet ENSv2 database indexing

Enabled by `NAMESPACE=mainnet` and `PLUGINS=subgraph,basenames,lineanames,threedns`.
ENSApi and the legacy `subgraph_domains`/`subgraph_resolvers` tables are unchanged.
This is a database projection for the mainnet ENSv2 ETH Registry and all
`PermissionedResolver` proxies deployed by the ENS Verifiable Factory, not full
ENSv2 subregistry coverage:

| Contract                         | Address / Discovery                                                                              | Start block |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | ----------- |
| ETH Registry                     | `0xf60aba43e1f7f3dab1186ff03b561401c9df85e2`                                                     | 26105621    |
| Verifiable Factory (for proxies) | `0x77510ba162dfea3d8989e3f0928a691b345730d2` (`ProxyDeployed.proxyAddress` via `ponder.factory`) | 26105299    |
| Permissioned Resolver proxies    | Dynamically discovered from `MainnetVerifiableFactory`                                           | 26105299    |

The registry deployment was verified through Sourcify. Individual user
`PermissionedResolver` proxies (such as `0x6a2f…056f` for `zzfzz.eth` or
`0xaC63…714a` for `shimmer.eth`) are discovered automatically via Ponder's
`factory()` filter on `ENS: Verifiable Factory`, so unrelated contracts emitting
generic `Initialized`/`Upgraded` events are ignored. The resolver implementation
was `0x565b0f456a04ac9b48758190e90030623cff57c5` when inspected.
Event ABIs come from the mainnet deployment artifacts at contracts-v2 commit
`241fa261ebece028d908610f7c1a306efa947a89`.

## Cache ingestion

Every event in each configured event ABI has a registered handler, including
administrative events with no current-state update. Ponder fetches the
matching logs, transactions and blocks and maintains `ponder_sync.intervals`.
Do not insert into those tables yourself. Receipt fetching is not enabled.
Unknown event signatures introduced by a future proxy upgrade require updating
the ABI and subscriptions; this is not a wildcard raw-log subscription.

Use the workspace Ponder installation and an unused entity schema for the changed
Build ID. The existing `ponder_sync` cache can be retained:

```sh
NAMESPACE=mainnet \
PLUGINS=subgraph,basenames,lineanames,threedns \
ENSINDEXER_SCHEMA_NAME=subgraph_with_ensv2 \
pnpm start
```

Existing connection and ENSRainbow configuration still applies. Historical
application handlers run over the configured ranges; cache reuse avoids repeat
RPC downloads, not application processing. No production schema is dropped by
this implementation.

## State updates

| Event                                                                     | Database update                                                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `LabelRegistered` / `LabelReserved`                                       | Set label, namehash, token, owner, expiry and registration state; reset resolver/subregistry before subsequent update events |
| `TransferSingle` / `TransferBatch`                                        | Update token ownership; zero-value transfers do nothing                                                                      |
| `TokenRegenerated`                                                        | Change token ID without changing the stable storage ID                                                                       |
| `ResolverUpdated` / `SubregistryUpdated`                                  | Set the selected resolver/subregistry                                                                                        |
| `ExpiryUpdated` / `LabelUnregistered`                                     | Update expiry / deactivate registration                                                                                      |
| `Linked`                                                                  | Set `(chain, resolver, node) → recordId`; zero means unlink                                                                  |
| `AddressUpdated` / `TextUpdated`                                          | Upsert a coin-type address / text key within the shared record                                                               |
| `DataUpdated` / `InterfaceUpdated` / `ContenthashUpdated` / `NameUpdated` | Update the corresponding record value                                                                                        |
| Other ABI events                                                          | Retain in the Ponder sync cache and `subgraph_ensv2_events`                                                                  |

Tables in `ENSINDEXER_SCHEMA_NAME`:

- `subgraph_ensv2_domains`: registry state keyed by chain, registry and stable storage ID.
- `subgraph_ensv2_resolver_links`: name-to-record associations scoped to a resolver.
- `subgraph_ensv2_resolver_records`: shared record contents, with decimal coin-type keys.

Names may share one record. Record updates are retained even when no indexed name
currently selects that resolver. Selection is enforced when reading by joining
through the domain's current resolver. Relinking selects the new bundle without
copying values; unlinking uses the root-name default record, if any. Default
fallback applies to the entire record, not to individual missing fields.

A transfer changes ownership, not the selected resolver or address/text values.
Expiry is evaluated at query time: time passing alone emits no event.
`registered` records the last registration/unregistration event, not a clock.
A Base address (coin type `2147492101`) must not be treated as an ETH address
(coin type `60`). All stored address bytes remain keyed by their original coin type.

## Queries

Replace `subgraph_with_ensv2` with your schema. This query returns records for
registered, unexpired `.eth` names whose selected resolver is indexed, applying
explicit-link or root-default selection. Missing individual values stay missing.

```sql
SELECT d.node, d.label, d.owner, d.resolver, d.expiry,
       r.record_id,
       r.values -> 'addresses' ->> '60' AS eth_address,
       r.values -> 'addresses' ->> '2147492101' AS base_address,
       r.values -> 'texts' ->> 'com.twitter' AS twitter
FROM subgraph_with_ensv2.subgraph_ensv2_domains d
LEFT JOIN subgraph_with_ensv2.subgraph_ensv2_resolver_links l
  ON l.chain_id = d.chain_id AND l.resolver = d.resolver AND l.node = d.node
LEFT JOIN subgraph_with_ensv2.subgraph_ensv2_resolver_links fallback
  ON fallback.chain_id = d.chain_id AND fallback.resolver = d.resolver
 AND fallback.node = '0x0000000000000000000000000000000000000000000000000000000000000000'
LEFT JOIN subgraph_with_ensv2.subgraph_ensv2_resolver_records r
  ON r.chain_id = d.chain_id AND r.resolver = d.resolver
 AND r.record_id = COALESCE(NULLIF(l.record_id, 0), NULLIF(fallback.record_id, 0))
WHERE d.registered AND d.expiry > extract(epoch FROM now())
  AND d.owner <> '0x0000000000000000000000000000000000000000';
```

Verify raw ingestion by emitter, not by transaction destination (a controller may
be the direct transaction recipient):

```sql
SELECT address, count(*), min(block_number), max(block_number)
FROM ponder_sync.logs
WHERE chain_id = 1 AND address IN (
  '0xf60aba43e1f7f3dab1186ff03b561401c9df85e2',
  '0x6a2fefe2858d229d59bc91f10198298f5def056f'
)
GROUP BY address;
```

Custom resolver contracts deployed outside `ENS: Verifiable Factory` and child
registries are not discovered automatically.
ABI values are not projected because `ABIUpdated` omits the bytes; its raw event
is still captured in both the sync cache and application history. `Cleared` is an inherited ABI event not emitted by the pinned
PermissionedResolver implementation and is recorded in history without changing current state. A proxy
upgrade changing these semantics needs an explicit implementation update.

## Event coverage and registration expiry

On 2026-12-07, both files were compared with the full verified contract ABIs from
Sourcify: all 16 ETH Registry and 14 Permissioned Resolver event definitions
match, including parameter order/types and indexed flags. The resolver's EIP-1967
slot still selected the implementation listed above. The ABI coverage tests pin
these verified event definitions. Future upgrades must be checked again.

`LabelRegistered.expiry` and `LabelReserved.expiry` are written immediately;
`ExpiryUpdated.newExpiry` subsequently replaces that value. The supplied
transaction fixture verifies `zzfzz.eth` starts with expiry `1812052727` without
an `ExpiryUpdated` event.

## History and current-state provenance

`subgraph_ensv2_events` contains every subscribed event, including events with no
current-state projection. It stores the contract, event name, block number/hash,
transaction hash/index, log index, timestamp, raw topics/data and decoded args.
Bigints in `args` are decimal strings. Event IDs are opaque identifiers derived
from chain ID, block hash and log index; **sort by block number and log index,
not by ID or timestamp**. Timestamps cannot distinguish events in the same block.

The following `*_changed` tables follow the `subgraph_*_changed` recording pattern—every table includes `id`, `chain_id`, `block_number`, `log_index`, `timestamp`, and `transaction_id`, and Ponder automatically creates its paired `_reorg__subgraph_ensv2_*_changed` table:

| Table                                     | Legacy counterpart                | Source event(s) & contents                                                                                      |
| ----------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `subgraph_ensv2_addr_changed`             | `subgraph_addr_changed`           | `AddressUpdated` (coinType `60` / ETH): `record_id`, `addr`                                                     |
| `subgraph_ensv2_multicoin_addr_changed`   | `subgraph_multicoin_addr_changed` | `AddressUpdated` (all coin types): `record_id`, `coin_type`, `address_bytes`                                    |
| `subgraph_ensv2_text_changed`             | `subgraph_text_changed`           | `TextUpdated`: `record_id`, `key`, `value`                                                                      |
| `subgraph_ensv2_name_changed`             | `subgraph_name_changed`           | `NameUpdated`: `record_id`, `name`                                                                              |
| `subgraph_ensv2_contenthash_changed`      | `subgraph_contenthash_changed`    | `ContenthashUpdated`: `record_id`, `hash`                                                                       |
| `subgraph_ensv2_abi_changed`              | `subgraph_abi_changed`            | `ABIUpdated`: `record_id`, `content_type`                                                                       |
| `subgraph_ensv2_interface_changed`        | `subgraph_interface_changed`      | `InterfaceUpdated`: `record_id`, `interface_id`, `implementer`                                                  |
| `subgraph_ensv2_data_changed`             | _(replaces `pubkey_changed`)_     | `DataUpdated`: `record_id`, `key`, `value` (ENSv2 drops `PubkeyChanged` in favor of `DataUpdated`)              |
| `subgraph_ensv2_cleared_changed`          | `subgraph_version_changed`        | `Cleared`: `record_id` (ENSv2 record-level clear event)                                                         |
| `subgraph_ensv2_version_changed`          | `subgraph_version_changed`        | `Initialized`: `resolver`, `version`                                                                            |
| `subgraph_ensv2_eac_roles_changed`        | `subgraph_authorisation_changed`  | `EACRolesChanged` (Registry & Resolver): `address`, `resource`, `account`, `old_role_bitmap`, `new_role_bitmap` |
| `subgraph_ensv2_approval_for_all_changed` | `subgraph_authorisation_changed`  | `ApprovalForAll` (Registry): `registry`, `account`, `operator`, `approved`                                      |
| `subgraph_ensv2_domain_changed`           | Domain event tables               | Domain state snapshot (`event_name`, `transfer_index`, owner, resolver, subregistry, expiry, etc.)              |
| `subgraph_ensv2_resolver_link_changed`    | —                                 | `Linked`: `resolver`, `node`, `dns_name`, `record_id`                                                           |

Every `*_changed` row carries `block_number`, `log_index`, `timestamp`, and `transaction_id` directly so it can be queried and ordered without joining `subgraph_ensv2_events` (though its `id` still matches `subgraph_ensv2_events.id` for non-batch events). Text keys/values
and name values are JSON strings so even embedded null characters can be retained
without PostgreSQL text-column errors. Empty strings/bytes are retained as
explicit updates; they must not be skipped when reconstructing state.

Every current domain, link and resolver record has `last_event_id`, identifying
the event that last mutated it. Domain snapshots also carry that ID. Batch
transfers create one snapshot per item with a distinct `id` and `transfer_index`.

Ponder processes the history writes and current-state writes in the same event
transaction. Do not independently write these tables. On interruption, uncommitted
writes are lost together, and Ponder resumes/replays from its persisted recovery
checkpoint. Ponder manages rollback of these onchain tables on reorgs: history
represents the currently indexed canonical chain, not an archive of orphaned logs.

A valid `last_event_id` proves provenance within the indexed data; it does **not**
prove the indexer has reached the chain head. A quiet record can legitimately have
an old last-event timestamp. Check Ponder's indexing status and persisted
`_ponder_checkpoint` separately, and compare indexed progress with the chain
head/finalized head. `ponder_sync` coverage is fetched data, not proof that
application handlers have applied it.

### Inspect text history

```sql
SELECT c.record_id, c.key, c.value,
       e.block_number, e.log_index, e.transaction_hash, e.id
FROM subgraph_with_ensv2.subgraph_ensv2_text_changed c
JOIN subgraph_with_ensv2.subgraph_ensv2_events e ON e.id = c.id
WHERE c.chain_id = 1
  AND c.resolver = '0x6a2fefe2858d229d59bc91f10198298f5def056f'
  AND c.record_id = 2
ORDER BY e.block_number, e.log_index;
```

### Reconstruct a record at a particular event

Use the event ID as an inclusive cutoff. This reconstructs the whole record from
its update history, without trusting the mutable current-state table. It does
not require saving the entire record bundle again on every key update.
Replace `YOUR_EVENT_ID` and the resolver/record filter as needed.

```sql
WITH cutoff AS (
  SELECT chain_id, block_number, log_index
  FROM subgraph_with_ensv2.subgraph_ensv2_events
  WHERE id = 'YOUR_EVENT_ID'
), changes AS (
  SELECT e.event_name AS kind,
         COALESCE(e.args ->> 'key', e.args ->> 'coinType',
                  e.args ->> 'interfaceId', '') AS key,
         CASE e.event_name
           WHEN 'AddressUpdated' THEN e.args ->> 'addressBytes'
           WHEN 'TextUpdated' THEN e.args ->> 'value'
           WHEN 'DataUpdated' THEN e.args ->> 'value'
           WHEN 'InterfaceUpdated' THEN lower(e.args ->> 'implementer')
           WHEN 'NameUpdated' THEN e.args ->> 'primaryName'
           WHEN 'ContenthashUpdated' THEN e.args ->> 'hash'
         END AS value,
         e.block_number, e.log_index
  FROM subgraph_with_ensv2.subgraph_ensv2_events e
  JOIN cutoff c ON c.chain_id = e.chain_id
  WHERE e.chain_id = 1
    AND e.address = '0x6a2fefe2858d229d59bc91f10198298f5def056f'
    AND e.args ->> 'recordId' = '2'
    AND e.event_name IN ('AddressUpdated', 'TextUpdated', 'DataUpdated',
                        'InterfaceUpdated', 'NameUpdated', 'ContenthashUpdated')
    AND (e.block_number, e.log_index) <= (c.block_number, c.log_index)
), latest AS (
  SELECT DISTINCT ON (kind, key) kind, key, value
  FROM changes
  ORDER BY kind, key, block_number DESC, log_index DESC
)
SELECT json_build_object(
  'addresses', COALESCE((SELECT json_object_agg(key, value) FROM latest WHERE kind = 'AddressUpdated'), '{}'::json),
  'texts', COALESCE((SELECT json_object_agg(key, value) FROM latest WHERE kind = 'TextUpdated'), '{}'::json),
  'data', COALESCE((SELECT json_object_agg(key, value) FROM latest WHERE kind = 'DataUpdated'), '{}'::json),
  'interfaces', COALESCE((SELECT json_object_agg(key, value) FROM latest WHERE kind = 'InterfaceUpdated'), '{}'::json),
  'name', COALESCE((SELECT value FROM latest WHERE kind = 'NameUpdated'), ''),
  'contenthash', COALESCE((SELECT value FROM latest WHERE kind = 'ContenthashUpdated'), '0x')
) AS reconstructed_values
FROM cutoff;
```

For a **name's** state at that cutoff, also select the latest domain snapshot and
latest name-link/default-link history at or before the same `(block_number,
log_index)`. Resolve the selected record using those historical links. Joining
historical record contents to the _current_ resolver or link would be incorrect.

To inspect ownership/resolver state at an exact domain-changing event:

```sql
SELECT h.*, e.block_number, e.log_index, e.transaction_hash
FROM subgraph_with_ensv2.subgraph_ensv2_domain_changed h
JOIN subgraph_with_ensv2.subgraph_ensv2_events e ON e.id = h.last_event_id
WHERE e.id = 'YOUR_EVENT_ID'
ORDER BY h.transfer_index;
```

### Check record provenance after restart

This query returns records with a missing or stale last-event pointer relative
to the committed event history. No rows means the pointers agree, not that the
chain head has been reached or that every value has been independently verified.
For a value-level audit, run reconstruction above at the latest event and compare
with `subgraph_ensv2_resolver_records.values`.

```sql
WITH last_change AS (
  SELECT DISTINCT ON (chain_id, address, args ->> 'recordId')
         chain_id, address, args ->> 'recordId' AS record_id, id
  FROM subgraph_with_ensv2.subgraph_ensv2_events
  WHERE event_name IN ('AddressUpdated', 'TextUpdated', 'DataUpdated',
                      'InterfaceUpdated', 'NameUpdated', 'ContenthashUpdated')
  ORDER BY chain_id, address, args ->> 'recordId', block_number DESC, log_index DESC
)
SELECT h.id AS expected_event_id, r.last_event_id, h.record_id, r.resolver
FROM last_change h
FULL JOIN subgraph_with_ensv2.subgraph_ensv2_resolver_records r
  ON r.chain_id = h.chain_id AND r.resolver = h.address
 AND r.record_id = h.record_id::numeric
WHERE r.last_event_id IS DISTINCT FROM h.id;
```
