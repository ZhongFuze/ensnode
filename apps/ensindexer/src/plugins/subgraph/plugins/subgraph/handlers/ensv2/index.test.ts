import { decodeEventLog, type Hex, keccak256, stringToHex, zeroAddress } from "viem";
import { namehash } from "viem/ens";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MainnetETHRegistryEvents, MainnetPermissionedResolverEvents } from "@ensnode/datasources";

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (input: { context: unknown; event: unknown }) => Promise<void>>(),
}));
vi.mock("@/lib/indexing-engines/ponder", () => ({
  addOnchainEventListener: (
    name: string,
    fn: (input: { context: unknown; event: unknown }) => Promise<void>,
  ) => handlers.set(name, fn),
  ensIndexerSchema: {
    subgraphENSv2Event: "event",
    subgraphENSv2DomainChanged: "domain_changed",
    subgraphENSv2ResolverLinkChanged: "link_changed",
    subgraphENSv2AddrChanged: "eth_addr_changed",
    subgraphENSv2MulticoinAddrChanged: "addr_changed",
    subgraphENSv2TextChanged: "text_changed",
    subgraphENSv2NameChanged: "name_changed",
    subgraphENSv2ContenthashChanged: "contenthash_changed",
    subgraphENSv2AbiChanged: "abi_changed",
    subgraphENSv2DataChanged: "data_changed",
    subgraphENSv2InterfaceChanged: "interface_changed",
    subgraphENSv2ClearedChanged: "cleared_changed",
    subgraphENSv2VersionChanged: "version_changed",
    subgraphENSv2EacRolesChanged: "eac_roles_changed",
    subgraphENSv2ApprovalForAllChanged: "approval_for_all_changed",
    subgraphENSv2Domain: "domain",
    subgraphENSv2ResolverLink: "link",
    subgraphENSv2ResolverRecord: "record",
  },
}));

import attachHandlers from "./index";
import receipt from "./receipt.fixture.json";

type Row = Record<string, unknown>;
const rows = new Map<string, Row>();
const keyOf = (table: string, row: Row) =>
  row.id
    ? JSON.stringify([table, row.id])
    : JSON.stringify(
        [
          table,
          row.chainId,
          row.registry ?? row.resolver,
          table === "domain" ? row.storageId : table === "link" ? row.node : row.recordId,
        ],
        (_, value) => (typeof value === "bigint" ? value.toString() : value),
      );
const context = {
  chain: { id: 1 },
  ensDb: {
    find: vi.fn(async (table: string, key: Row) => rows.get(keyOf(table, key)) ?? null),
    insert: vi.fn((table: string) => ({
      values: (row: Row) => ({
        // biome-ignore lint/suspicious/noThenProperty: Model Ponder's awaitable insert builder and chained upserts.
        then: (resolve: () => void) => {
          const key = keyOf(table, row);
          if (rows.has(key)) throw new Error(`Duplicate history key: ${key}`);
          rows.set(key, row);
          resolve();
        },
        onConflictDoUpdate: async (update: Row) => {
          const key = keyOf(table, row);
          rows.set(key, rows.has(key) ? { ...rows.get(key), ...update } : row);
        },
      }),
    })),
  },
};
const registry = "0xf60aba43e1f7f3dab1186ff03b561401c9df85e2";
const resolver = "0x6a2fefe2858d229d59bc91f10198298f5def056f";
const owner = "0xb86ff7e3f4e6186dfd25cff40605441d0c0481c4";
const recipient = "0xcbcca6e22d90b8d2b829852a8d551e8410f40956";
const labelHash = keccak256(stringToHex("zmjjkk"));
const tokenId = BigInt(labelHash) & ~0xffffffffn;
let nextLogIndex = 0;
async function emit(
  contract: "MainnetETHRegistry" | "MainnetPermissionedResolver",
  eventName: string,
  args: unknown,
  log: Row = {},
) {
  const fn = handlers.get(`subgraph/${contract}:${eventName}`);
  if (!fn) throw new Error(`Missing handler: ${eventName}`);
  await fn({
    context,
    event: {
      args,
      block: { timestamp: 100n, number: 10n, hash: `0x${"11".repeat(32)}` },
      transaction: { hash: `0x${"22".repeat(32)}`, transactionIndex: 0 },
      log: {
        address: contract === "MainnetETHRegistry" ? registry : resolver,
        logIndex: nextLogIndex++,
        topics: [],
        data: "0x",
        ...log,
      },
    },
  });
}
const get = (table: string, key: Row) => rows.get(keyOf(table, { chainId: 1, ...key }));

const history = (table: string) =>
  [...rows.entries()].filter(([key]) => key.startsWith(`["${table}",`)).map(([, row]) => row);

beforeEach(() => {
  nextLogIndex = 0;
  rows.clear();
  handlers.clear();
  attachHandlers();
});

describe("mainnet ENSv2 subscriptions and persistence", () => {
  it("subscribes every configured event, including administrative logs", () => {
    expect(handlers.size).toBe(
      MainnetETHRegistryEvents.length + MainnetPermissionedResolverEvents.length,
    );
    for (const event of MainnetETHRegistryEvents)
      expect(handlers.has(`subgraph/MainnetETHRegistry:${event.name}`)).toBe(true);
    for (const event of MainnetPermissionedResolverEvents)
      expect(handlers.has(`subgraph/MainnetPermissionedResolver:${event.name}`)).toBe(true);
  });

  it("retains no-argument administrative events without mutating state", async () => {
    await emit("MainnetETHRegistry", "RegistryCreated", {});
    await emit("MainnetPermissionedResolver", "ResolverCreated", {});
    expect(history("domain")).toHaveLength(0);
  });

  it("replays all 19 logs from the supplied mainnet transaction", async () => {
    expect(receipt.logs).toHaveLength(19);
    for (const log of receipt.logs) {
      const contract =
        log.address === registry ? "MainnetETHRegistry" : "MainnetPermissionedResolver";
      const decoded = decodeEventLog({
        abi:
          contract === "MainnetETHRegistry"
            ? MainnetETHRegistryEvents
            : MainnetPermissionedResolverEvents,
        topics: log.topics as [Hex, ...Hex[]],
        data: log.data as Hex,
      });
      await emit(contract, decoded.eventName, decoded.args ?? {}, {
        topics: log.topics,
        data: log.data,
        logIndex: Number(log.logIndex),
      });
    }
    expect(get("domain", { registry, storageId: tokenId })).toMatchObject({
      node: namehash("zmjjkk.eth"),
      label: "zmjjkk",
      expiry: 1812021191n,
      owner,
      resolver,
    });
    expect(get("link", { resolver, node: namehash("zmjjkk.eth") })).toMatchObject({ recordId: 1n });
    expect(get("link", { resolver, node: namehash("zzfzz.eth") })).toMatchObject({ recordId: 2n });
    expect(history("event")).toHaveLength(19);
    expect(history("addr_changed")).toHaveLength(2);
    expect(history("eth_addr_changed")).toHaveLength(2);
    expect(history("version_changed")).toHaveLength(1);
    expect(history("eac_roles_changed").length).toBeGreaterThan(0);
    const zzfzz = history("domain").find((row) => row.label === "zzfzz");
    expect(zzfzz?.expiry).toBe(1812052727n);
    const registration = history("event").find(
      (row) => row.eventName === "LabelRegistered" && (row.args as Row).label === "zzfzz",
    );
    expect(registration?.args).toMatchObject({ expiry: "1812052727" });
    expect(get("record", { resolver, recordId: 1n })).toMatchObject({
      values: { addresses: { "60": owner } },
    });
    expect(get("record", { resolver, recordId: 2n })).toMatchObject({
      values: { addresses: { "60": owner } },
    });
  });

  it("tracks registration, transfer and regeneration on one row without clearing records", async () => {
    await emit("MainnetETHRegistry", "LabelRegistered", {
      tokenId,
      labelHash,
      label: "zmjjkk",
      owner,
      expiry: 200n,
      sender: owner,
    });
    await emit("MainnetETHRegistry", "ResolverUpdated", { tokenId, resolver, sender: owner });
    await emit("MainnetETHRegistry", "TransferSingle", {
      operator: owner,
      from: owner,
      to: recipient,
      id: tokenId,
      value: 1n,
    });
    await emit("MainnetETHRegistry", "TransferSingle", {
      operator: owner,
      from: recipient,
      to: zeroAddress,
      id: tokenId,
      value: 1n,
    });
    await emit("MainnetETHRegistry", "TokenRegenerated", {
      oldTokenId: tokenId,
      newTokenId: tokenId + 1n,
    });
    await emit("MainnetETHRegistry", "TransferSingle", {
      operator: owner,
      from: zeroAddress,
      to: recipient,
      id: tokenId + 1n,
      value: 1n,
    });
    expect(history("domain")).toHaveLength(1);
    expect(get("domain", { registry, storageId: tokenId })).toMatchObject({
      node: namehash("zmjjkk.eth"),
      owner: recipient,
      resolver,
      tokenId: tokenId + 1n,
      registered: true,
    });
  });

  it("ignores zero-value transfers and handles TransferBatch", async () => {
    await emit("MainnetETHRegistry", "TransferSingle", {
      operator: owner,
      from: owner,
      to: recipient,
      id: tokenId,
      value: 0n,
    });
    expect(history("domain")).toHaveLength(0);
    await emit("MainnetETHRegistry", "TransferBatch", {
      operator: owner,
      from: owner,
      to: recipient,
      ids: [tokenId, tokenId + (1n << 32n)],
      values: [1n, 0n],
    });
    expect(history("domain")).toHaveLength(1);
    expect(get("domain", { registry, storageId: tokenId })).toMatchObject({ owner: recipient });
  });

  it("retains shared record contents across relinks and unlinking", async () => {
    await emit("MainnetPermissionedResolver", "TextUpdated", {
      recordId: 2n,
      keyHash: labelHash,
      key: "com.twitter",
      value: "zzefuzze",
    });
    for (const node of [namehash("one.eth"), namehash("two.eth")]) {
      await emit("MainnetPermissionedResolver", "Linked", { recordId: 2n, node, name: "0x00" });
    }
    await emit("MainnetPermissionedResolver", "Linked", {
      recordId: 0n,
      node: namehash("one.eth"),
      name: "0x00",
    });
    expect(get("link", { resolver, node: namehash("one.eth") })).toMatchObject({ recordId: 0n });
    expect(get("link", { resolver, node: namehash("two.eth") })).toMatchObject({ recordId: 2n });
    expect(get("record", { resolver, recordId: 2n })).toMatchObject({
      values: { texts: { "com.twitter": "zzefuzze" } },
    });
  });
  it("preserves ordered changes and links current values to the last applied event", async () => {
    await emit("MainnetPermissionedResolver", "TextUpdated", {
      recordId: 2n,
      keyHash: labelHash,
      key: "com.twitter",
      value: "first",
    });
    const firstEvent = get("record", { resolver, recordId: 2n })?.lastEventId;
    await emit("MainnetPermissionedResolver", "TextUpdated", {
      recordId: 2n,
      keyHash: labelHash,
      key: "com.twitter",
      value: "",
    });
    const record = get("record", { resolver, recordId: 2n });
    expect(history("text_changed").map((row) => row.value)).toEqual(["first", ""]);
    expect(record?.lastEventId).not.toBe(firstEvent);
    expect(get("text_changed", { id: record?.lastEventId })).toMatchObject({ value: "" });
    expect(get("event", { id: record?.lastEventId })).toMatchObject({
      eventName: "TextUpdated",
      logIndex: 1,
    });
    expect(record).toMatchObject({ values: { texts: { "com.twitter": "" } } });
  });

  it("gives each item of a batch its own domain snapshot", async () => {
    await emit("MainnetETHRegistry", "TransferBatch", {
      operator: owner,
      from: owner,
      to: recipient,
      ids: [tokenId, tokenId + (1n << 32n)],
      values: [1n, 1n],
    });
    expect(history("event")).toHaveLength(1);
    expect(history("domain_changed").map((row) => row.transferIndex)).toEqual([0, 1]);
    expect(new Set(history("domain_changed").map((row) => row.id)).size).toBe(2);
    expect(new Set(history("domain_changed").map((row) => row.lastEventId)).size).toBe(1);
  });

  it("keeps contenthash, name, abi, data, interface, cleared, version and access-control histories with shared event metadata", async () => {
    await emit("MainnetPermissionedResolver", "AddressUpdated", {
      recordId: 2n,
      coinType: 60n,
      addressBytes: owner,
    });
    await emit("MainnetPermissionedResolver", "AddressUpdated", {
      recordId: 2n,
      coinType: 2147492101n,
      addressBytes: recipient,
    });
    await emit("MainnetPermissionedResolver", "NameUpdated", {
      recordId: 2n,
      primaryName: "zzfzz.eth",
    });
    await emit("MainnetPermissionedResolver", "ContenthashUpdated", {
      recordId: 2n,
      hash: "0x1234",
    });
    await emit("MainnetPermissionedResolver", "ABIUpdated", {
      recordId: 2n,
      contentType: 1n,
    });
    await emit("MainnetPermissionedResolver", "DataUpdated", {
      recordId: 2n,
      keyHash: labelHash,
      key: "test",
      value: "0xabcd",
    });
    await emit("MainnetPermissionedResolver", "InterfaceUpdated", {
      recordId: 2n,
      interfaceId: "0x12345678",
      implementer: owner,
    });
    await emit("MainnetPermissionedResolver", "Cleared", {
      recordId: 2n,
    });
    await emit("MainnetPermissionedResolver", "Initialized", {
      version: 1n,
    });
    await emit("MainnetPermissionedResolver", "EACRolesChanged", {
      resource: 2n,
      account: owner,
      oldRoleBitmap: 0n,
      newRoleBitmap: 3n,
    });
    await emit("MainnetETHRegistry", "EACRolesChanged", {
      resource: tokenId,
      account: recipient,
      oldRoleBitmap: 1n,
      newRoleBitmap: 0n,
    });
    await emit("MainnetETHRegistry", "ApprovalForAll", {
      account: owner,
      operator: recipient,
      approved: true,
    });

    const sharedMetadata = {
      chainId: 1,
      blockNumber: 10n,
      timestamp: 100n,
      transactionID: `0x${"22".repeat(32)}`,
    };
    expect(history("eth_addr_changed")).toHaveLength(1);
    expect(history("eth_addr_changed")[0]).toMatchObject({
      ...sharedMetadata,
      recordId: 2n,
      addr: owner,
    });
    expect(history("addr_changed")).toHaveLength(2);
    expect(history("name_changed")[0]).toMatchObject({ ...sharedMetadata, name: "zzfzz.eth" });
    expect(history("contenthash_changed")[0]).toMatchObject({ ...sharedMetadata, hash: "0x1234" });
    expect(history("abi_changed")[0]).toMatchObject({ ...sharedMetadata, contentType: 1n });
    expect(history("data_changed")[0]).toMatchObject({
      ...sharedMetadata,
      key: "test",
      value: "0xabcd",
    });
    expect(history("interface_changed")[0]).toMatchObject({
      ...sharedMetadata,
      interfaceId: "0x12345678",
      implementer: owner,
    });
    expect(history("cleared_changed")[0]).toMatchObject({ ...sharedMetadata, recordId: 2n });
    expect(history("version_changed")[0]).toMatchObject({
      ...sharedMetadata,
      resolver,
      version: 1n,
    });
    expect(history("eac_roles_changed")).toHaveLength(2);
    expect(history("eac_roles_changed")[0]).toMatchObject({
      ...sharedMetadata,
      address: resolver,
      resource: 2n,
      account: owner,
      oldRoleBitmap: 0n,
      newRoleBitmap: 3n,
    });
    expect(history("eac_roles_changed")[1]).toMatchObject({
      ...sharedMetadata,
      address: registry,
      resource: tokenId,
      account: recipient,
      oldRoleBitmap: 1n,
      newRoleBitmap: 0n,
    });
    expect(history("approval_for_all_changed")[0]).toMatchObject({
      ...sharedMetadata,
      registry,
      account: owner,
      operator: recipient,
      approved: true,
    });
  });
});
