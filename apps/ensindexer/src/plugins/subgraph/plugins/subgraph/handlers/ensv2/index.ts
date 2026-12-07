import { makeStorageId, type TokenId } from "enssdk";
import { zeroAddress } from "viem";

import { MainnetETHRegistryEvents, MainnetPermissionedResolverEvents } from "@ensnode/datasources";

import {
  addOnchainEventListener,
  ensIndexerSchema,
  type IndexingEngineContext,
} from "@/lib/indexing-engines/ponder";
import type { LogEventBase } from "@/lib/ponder-helpers";

import {
  insertEventHistory,
  insertRegistryChange,
  insertResolverChange,
  sharedENSv2EventValues,
} from "./history";
import {
  emptyRecordValues,
  type RegistryUpdate,
  type ResolverUpdate,
  reduceDomain,
  reduceRecord,
} from "./state";

async function handleRegistry(
  context: IndexingEngineContext,
  event: LogEventBase,
  update: RegistryUpdate,
) {
  const lastEventId = await insertEventHistory(context, event, update);
  await insertRegistryChange(context, event, lastEventId, update);

  if (
    ![
      "LabelRegistered",
      "LabelReserved",
      "LabelUnregistered",
      "ResolverUpdated",
      "SubregistryUpdated",
      "ExpiryUpdated",
      "TokenRegenerated",
      "TransferSingle",
      "TransferBatch",
    ].includes(update.eventName)
  )
    return;
  const args = update.args ?? {};
  const ids =
    update.eventName === "TransferBatch"
      ? update.args.ids
      : update.eventName === "TransferSingle"
        ? [update.args.id]
        : update.eventName === "TokenRegenerated"
          ? [update.args.newTokenId]
          : "tokenId" in args
            ? [args.tokenId]
            : [];

  for (const [index, tokenId] of ids.entries()) {
    if (update.eventName === "TransferSingle" && update.args.value === 0n) continue;
    if (update.eventName === "TransferBatch" && update.args.values[index] === 0n) continue;
    const key = {
      chainId: context.chain.id,
      registry: event.log.address,
      storageId: makeStorageId(tokenId as TokenId),
    };
    const previous = await context.ensDb.find(ensIndexerSchema.subgraphENSv2Domain, key);
    const state = previous ?? {
      ...key,
      tokenId,
      owner: zeroAddress,
      resolver: zeroAddress,
      subregistry: zeroAddress,
      expiry: 0n,
      registered: false,
      updatedAt: event.block.timestamp,
      lastEventId,
    };
    let next = reduceDomain(state, update, event.block.timestamp);
    if (update.eventName === "TransferSingle" || update.eventName === "TransferBatch") {
      next = {
        ...state,
        tokenId,
        owner: update.args.to.toLowerCase() as `0x${string}`,
        updatedAt: event.block.timestamp,
      };
    }
    next = { ...next, lastEventId };
    await context.ensDb.insert(ensIndexerSchema.subgraphENSv2DomainChanged).values({
      ...sharedENSv2EventValues(context, event, `${lastEventId}-${index}`),
      ...next,
      eventName: update.eventName,
      transferIndex: index,
    });
    await context.ensDb
      .insert(ensIndexerSchema.subgraphENSv2Domain)
      .values(next)
      .onConflictDoUpdate(next);
  }
}

async function handleResolver(
  context: IndexingEngineContext,
  event: LogEventBase,
  update: ResolverUpdate,
) {
  const lastEventId = await insertEventHistory(context, event, update);
  const key = { chainId: context.chain.id, resolver: event.log.address };
  if (update.eventName === "Linked") {
    const link = {
      ...key,
      node: update.args.node,
      dnsName: update.args.name,
      lastEventId,
      recordId: update.args.recordId,
      updatedAt: event.block.timestamp,
    };
    await context.ensDb.insert(ensIndexerSchema.subgraphENSv2ResolverLinkChanged).values({
      ...sharedENSv2EventValues(context, event, lastEventId),
      ...link,
    });
    await context.ensDb
      .insert(ensIndexerSchema.subgraphENSv2ResolverLink)
      .values(link)
      .onConflictDoUpdate(link);
    return;
  }

  await insertResolverChange(context, event, lastEventId, update);

  if (
    ![
      "AddressUpdated",
      "TextUpdated",
      "DataUpdated",
      "InterfaceUpdated",
      "ContenthashUpdated",
      "NameUpdated",
    ].includes(update.eventName)
  )
    return;
  if (!("recordId" in update.args)) return;
  const recordKey = { ...key, recordId: update.args.recordId };
  const previous = await context.ensDb.find(
    ensIndexerSchema.subgraphENSv2ResolverRecord,
    recordKey,
  );
  const record = {
    ...recordKey,
    lastEventId,
    values: reduceRecord(previous?.values ?? emptyRecordValues(), update),
    updatedAt: event.block.timestamp,
  };
  await context.ensDb
    .insert(ensIndexerSchema.subgraphENSv2ResolverRecord)
    .values(record)
    .onConflictDoUpdate(record);
}

export default function attachMainnetENSv2Handlers() {
  // Subscribe to every ABI event, including administrative events retained only in history.
  for (const item of MainnetETHRegistryEvents) {
    addOnchainEventListener(
      `subgraph/MainnetETHRegistry:${item.name}`,
      async ({ context, event }) => {
        await handleRegistry(context, event, {
          eventName: item.name,
          args: event.args,
        } as RegistryUpdate);
      },
    );
  }
  for (const item of MainnetPermissionedResolverEvents) {
    addOnchainEventListener(
      `subgraph/MainnetPermissionedResolver:${item.name}`,
      async ({ context, event }) => {
        await handleResolver(context, event, {
          eventName: item.name,
          args: event.args,
        } as ResolverUpdate);
      },
    );
  }
}
