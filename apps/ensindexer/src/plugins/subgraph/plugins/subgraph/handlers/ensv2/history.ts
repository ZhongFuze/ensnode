import type { ENSv2EventArguments } from "@ensnode/ensdb-sdk/ensindexer-abstract";

import { ensIndexerSchema, type IndexingEngineContext } from "@/lib/indexing-engines/ponder";
import type { LogEventBase } from "@/lib/ponder-helpers";

import type { RegistryUpdate, ResolverUpdate } from "./state";

const ETH_COIN_TYPE = 60n;

export function sharedENSv2EventValues(
  context: IndexingEngineContext,
  event: LogEventBase,
  id: string,
) {
  return {
    id,
    chainId: context.chain.id,
    blockNumber: event.block.number,
    logIndex: event.log.logIndex,
    timestamp: event.block.timestamp,
    transactionID: event.transaction.hash,
  };
}

export async function insertEventHistory(
  context: IndexingEngineContext,
  event: LogEventBase,
  update: RegistryUpdate | ResolverUpdate,
): Promise<string> {
  const id = `${context.chain.id}-${event.block.hash}-${event.log.logIndex}`;
  const args = JSON.parse(
    JSON.stringify(update.args ?? {}, (_, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  ) as ENSv2EventArguments;
  await context.ensDb.insert(ensIndexerSchema.subgraphENSv2Event).values({
    id,
    chainId: context.chain.id,
    address: event.log.address,
    eventName: update.eventName,
    blockNumber: event.block.number,
    blockHash: event.block.hash,
    timestamp: event.block.timestamp,
    transactionHash: event.transaction.hash,
    transactionIndex: event.transaction.transactionIndex,
    logIndex: event.log.logIndex,
    args,
    topics: event.log.topics,
    data: event.log.data,
  });
  return id;
}

export async function insertRegistryChange(
  context: IndexingEngineContext,
  event: LogEventBase,
  id: string,
  update: RegistryUpdate,
) {
  const shared = sharedENSv2EventValues(context, event, id);
  switch (update.eventName) {
    case "EACRolesChanged":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2EacRolesChanged).values({
        ...shared,
        address: event.log.address,
        resource: update.args.resource,
        account: update.args.account.toLowerCase() as `0x${string}`,
        oldRoleBitmap: update.args.oldRoleBitmap,
        newRoleBitmap: update.args.newRoleBitmap,
      });
      break;
    case "ApprovalForAll":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2ApprovalForAllChanged).values({
        ...shared,
        registry: event.log.address,
        account: update.args.account.toLowerCase() as `0x${string}`,
        operator: update.args.operator.toLowerCase() as `0x${string}`,
        approved: update.args.approved,
      });
      break;
  }
}

export async function insertResolverChange(
  context: IndexingEngineContext,
  event: LogEventBase,
  id: string,
  update: ResolverUpdate,
) {
  const shared = sharedENSv2EventValues(context, event, id);
  const resolver = event.log.address;

  switch (update.eventName) {
    case "AddressUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2MulticoinAddrChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        coinType: update.args.coinType,
        addressBytes: update.args.addressBytes,
      });
      if (update.args.coinType === ETH_COIN_TYPE) {
        await context.ensDb.insert(ensIndexerSchema.subgraphENSv2AddrChanged).values({
          ...shared,
          resolver,
          recordId: update.args.recordId,
          addr: update.args.addressBytes,
        });
      }
      break;
    case "TextUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2TextChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        key: update.args.key,
        value: update.args.value,
      });
      break;
    case "NameUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2NameChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        name: update.args.primaryName,
      });
      break;
    case "ContenthashUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2ContenthashChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        hash: update.args.hash,
      });
      break;
    case "ABIUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2AbiChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        contentType: update.args.contentType,
      });
      break;
    case "DataUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2DataChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        key: update.args.key,
        value: update.args.value,
      });
      break;
    case "InterfaceUpdated":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2InterfaceChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
        interfaceId: update.args.interfaceId,
        implementer: update.args.implementer.toLowerCase() as `0x${string}`,
      });
      break;
    case "Cleared":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2ClearedChanged).values({
        ...shared,
        resolver,
        recordId: update.args.recordId,
      });
      break;
    case "Initialized":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2VersionChanged).values({
        ...shared,
        resolver,
        version: update.args.version,
      });
      break;
    case "EACRolesChanged":
      await context.ensDb.insert(ensIndexerSchema.subgraphENSv2EacRolesChanged).values({
        ...shared,
        address: resolver,
        resource: update.args.resource,
        account: update.args.account.toLowerCase() as `0x${string}`,
        oldRoleBitmap: update.args.oldRoleBitmap,
        newRoleBitmap: update.args.newRoleBitmap,
      });
      break;
  }
}
