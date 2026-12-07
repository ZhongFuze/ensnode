import { index, onchainTable, type PgColumnsBuilders, primaryKey } from "ponder";

/** Event-sourced resolver values; address keys are decimal coin types, and values retain empty deletions. */
export type ENSv2RecordValues = {
  addresses: Record<string, string>;
  texts: Record<string, string>;
  data: Record<string, string>;
  interfaces: Record<string, string>;
  contenthash: string;
  name: string;
};

/** JSON-preserved decoded event arguments; bigint values are decimal strings. */
export type ENSv2EventArguments = Record<string, unknown> | readonly unknown[];

export const subgraphENSv2Event = onchainTable(
  "subgraph_ensv2_events",
  (t) => ({
    id: t.text().primaryKey(),
    chainId: t.integer().notNull(),
    address: t.hex().notNull(),
    eventName: t.text().notNull(),
    blockNumber: t.bigint().notNull(),
    blockHash: t.hex().notNull(),
    timestamp: t.bigint().notNull(),
    transactionHash: t.hex().notNull(),
    transactionIndex: t.integer().notNull(),
    logIndex: t.integer().notNull(),
    args: t.json().notNull().$type<ENSv2EventArguments>(),
    topics: t.json().notNull().$type<readonly string[]>(),
    data: t.hex().notNull(),
  }),
  (t) => ({ position: index().on(t.chainId, t.address, t.blockNumber, t.logIndex) }),
);

const sharedENSv2EventColumns = (t: PgColumnsBuilders) => ({
  id: t.text().primaryKey(),
  chainId: t.integer().notNull(),
  blockNumber: t.bigint().notNull(),
  logIndex: t.integer().notNull(),
  timestamp: t.bigint().notNull(),
  transactionID: t.hex().notNull(),
});

const domainColumns = (t: PgColumnsBuilders) => ({
  chainId: t.integer().notNull(),
  registry: t.hex().notNull(),
  storageId: t.bigint().notNull(),
  tokenId: t.bigint().notNull(),
  node: t.hex(),
  labelHash: t.hex(),
  label: t.text(),
  owner: t.hex().notNull(),
  resolver: t.hex().notNull(),
  subregistry: t.hex().notNull(),
  expiry: t.bigint().notNull(),
  registered: t.boolean().notNull(),
  updatedAt: t.bigint().notNull(),
  lastEventId: t.text().notNull(),
});

export const subgraphENSv2Domain = onchainTable("subgraph_ensv2_domains", domainColumns, (t) => ({
  pk: primaryKey({ columns: [t.chainId, t.registry, t.storageId] }),
}));

export const subgraphENSv2DomainChanged = onchainTable(
  "subgraph_ensv2_domain_changed",
  (t) => ({
    ...sharedENSv2EventColumns(t),
    ...domainColumns(t),
    eventName: t.text().notNull(),
    transferIndex: t.integer().notNull(),
  }),
  (t) => ({
    domain: index().on(t.chainId, t.registry, t.storageId),
    domainOrdered: index().on(t.chainId, t.registry, t.storageId, t.blockNumber, t.logIndex),
  }),
);

const linkColumns = (t: PgColumnsBuilders) => ({
  chainId: t.integer().notNull(),
  resolver: t.hex().notNull(),
  node: t.hex().notNull(),
  dnsName: t.hex().notNull(),
  recordId: t.bigint().notNull(),
  updatedAt: t.bigint().notNull(),
  lastEventId: t.text().notNull(),
});

export const subgraphENSv2ResolverLink = onchainTable(
  "subgraph_ensv2_resolver_links",
  linkColumns,
  (t) => ({ pk: primaryKey({ columns: [t.chainId, t.resolver, t.node] }) }),
);

export const subgraphENSv2ResolverLinkChanged = onchainTable(
  "subgraph_ensv2_resolver_link_changed",
  (t) => ({
    ...sharedENSv2EventColumns(t),
    ...linkColumns(t),
  }),
  (t) => ({
    node: index().on(t.chainId, t.resolver, t.node),
    nodeOrdered: index().on(t.chainId, t.resolver, t.node, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2ResolverRecord = onchainTable(
  "subgraph_ensv2_resolver_records",
  (t) => ({
    chainId: t.integer().notNull(),
    resolver: t.hex().notNull(),
    recordId: t.bigint().notNull(),
    values: t.json().notNull().$type<ENSv2RecordValues>(),
    updatedAt: t.bigint().notNull(),
    lastEventId: t.text().notNull(),
  }),
  (t) => ({ pk: primaryKey({ columns: [t.chainId, t.resolver, t.recordId] }) }),
);

const recordChangeColumns = (t: PgColumnsBuilders) => ({
  ...sharedENSv2EventColumns(t),
  resolver: t.hex().notNull(),
  recordId: t.bigint().notNull(),
});

export const subgraphENSv2AddrChanged = onchainTable(
  "subgraph_ensv2_addr_changed",
  (t) => ({
    ...recordChangeColumns(t),
    addr: t.hex().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2MulticoinAddrChanged = onchainTable(
  "subgraph_ensv2_multicoin_addr_changed",
  (t) => ({
    ...recordChangeColumns(t),
    coinType: t.bigint().notNull(),
    addressBytes: t.hex().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId, t.coinType),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2TextChanged = onchainTable(
  "subgraph_ensv2_text_changed",
  (t) => ({
    ...recordChangeColumns(t),
    key: t.json().notNull().$type<string>(),
    value: t.json().notNull().$type<string>(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2NameChanged = onchainTable(
  "subgraph_ensv2_name_changed",
  (t) => ({
    ...recordChangeColumns(t),
    name: t.json().notNull().$type<string>(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2ContenthashChanged = onchainTable(
  "subgraph_ensv2_contenthash_changed",
  (t) => ({
    ...recordChangeColumns(t),
    hash: t.hex().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2AbiChanged = onchainTable(
  "subgraph_ensv2_abi_changed",
  (t) => ({
    ...recordChangeColumns(t),
    contentType: t.bigint().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2DataChanged = onchainTable(
  "subgraph_ensv2_data_changed",
  (t) => ({
    ...recordChangeColumns(t),
    key: t.json().notNull().$type<string>(),
    value: t.hex().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2InterfaceChanged = onchainTable(
  "subgraph_ensv2_interface_changed",
  (t) => ({
    ...recordChangeColumns(t),
    interfaceId: t.hex().notNull(),
    implementer: t.hex().notNull(),
  }),
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId, t.interfaceId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2ClearedChanged = onchainTable(
  "subgraph_ensv2_cleared_changed",
  recordChangeColumns,
  (t) => ({
    record: index().on(t.chainId, t.resolver, t.recordId),
    recordOrdered: index().on(t.chainId, t.resolver, t.recordId, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2VersionChanged = onchainTable(
  "subgraph_ensv2_version_changed",
  (t) => ({
    ...sharedENSv2EventColumns(t),
    resolver: t.hex().notNull(),
    version: t.bigint().notNull(),
  }),
  (t) => ({
    resolver: index().on(t.chainId, t.resolver),
    resolverOrdered: index().on(t.chainId, t.resolver, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2EacRolesChanged = onchainTable(
  "subgraph_ensv2_eac_roles_changed",
  (t) => ({
    ...sharedENSv2EventColumns(t),
    address: t.hex().notNull(),
    resource: t.bigint().notNull(),
    account: t.hex().notNull(),
    oldRoleBitmap: t.bigint().notNull(),
    newRoleBitmap: t.bigint().notNull(),
  }),
  (t) => ({
    resource: index().on(t.chainId, t.address, t.resource),
    account: index().on(t.chainId, t.address, t.account),
    resourceOrdered: index().on(t.chainId, t.address, t.resource, t.blockNumber, t.logIndex),
  }),
);

export const subgraphENSv2ApprovalForAllChanged = onchainTable(
  "subgraph_ensv2_approval_for_all_changed",
  (t) => ({
    ...sharedENSv2EventColumns(t),
    registry: t.hex().notNull(),
    account: t.hex().notNull(),
    operator: t.hex().notNull(),
    approved: t.boolean().notNull(),
  }),
  (t) => ({
    account: index().on(t.chainId, t.registry, t.account),
    accountOrdered: index().on(t.chainId, t.registry, t.account, t.blockNumber, t.logIndex),
  }),
);
