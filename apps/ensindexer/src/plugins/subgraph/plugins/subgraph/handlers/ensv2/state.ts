import { ETH_NODE, type LabelHash, makeSubdomainNode } from "enssdk";
import { type DecodeEventLogReturnType, zeroAddress } from "viem";

import type {
  MainnetETHRegistryEvents,
  MainnetPermissionedResolverEvents,
} from "@ensnode/datasources";
import type {
  ENSv2RecordValues,
  subgraphENSv2Domain,
} from "@ensnode/ensdb-sdk/ensindexer-abstract";

export type RegistryUpdate = DecodeEventLogReturnType<typeof MainnetETHRegistryEvents>;
export type ResolverUpdate = DecodeEventLogReturnType<typeof MainnetPermissionedResolverEvents>;
export type DomainState = typeof subgraphENSv2Domain.$inferInsert;

export const emptyRecordValues = (): ENSv2RecordValues => ({
  addresses: {},
  texts: {},
  data: {},
  interfaces: {},
  contenthash: "0x",
  name: "",
});

export function reduceRecord(values: ENSv2RecordValues, update: ResolverUpdate): ENSv2RecordValues {
  switch (update.eventName) {
    case "AddressUpdated":
      return {
        ...values,
        addresses: {
          ...values.addresses,
          [update.args.coinType.toString()]: update.args.addressBytes,
        },
      };
    case "TextUpdated":
      return { ...values, texts: { ...values.texts, [update.args.key]: update.args.value } };
    case "DataUpdated":
      return { ...values, data: { ...values.data, [update.args.key]: update.args.value } };
    case "InterfaceUpdated":
      return {
        ...values,
        interfaces: {
          ...values.interfaces,
          [update.args.interfaceId]: update.args.implementer.toLowerCase(),
        },
      };
    case "ContenthashUpdated":
      return { ...values, contenthash: update.args.hash };
    case "NameUpdated":
      return { ...values, name: update.args.primaryName };
    default:
      return values;
  }
}

export function reduceDomain(
  state: DomainState,
  update: RegistryUpdate,
  timestamp: bigint,
): DomainState {
  const next = { ...state, updatedAt: timestamp };
  switch (update.eventName) {
    case "LabelRegistered":
    case "LabelReserved": {
      const { tokenId, labelHash, label, expiry } = update.args;
      return {
        ...next,
        tokenId,
        labelHash,
        label,
        resolver: zeroAddress,
        subregistry: zeroAddress,
        node: makeSubdomainNode(labelHash as LabelHash, ETH_NODE),
        expiry,
        registered: update.eventName === "LabelRegistered",
        owner:
          update.eventName === "LabelRegistered"
            ? (update.args.owner.toLowerCase() as `0x${string}`)
            : zeroAddress,
      };
    }
    case "LabelUnregistered":
      return { ...next, owner: zeroAddress, registered: false, expiry: timestamp };
    case "ResolverUpdated":
      return { ...next, resolver: update.args.resolver.toLowerCase() as `0x${string}` };
    case "SubregistryUpdated":
      return { ...next, subregistry: update.args.subregistry.toLowerCase() as `0x${string}` };
    case "ExpiryUpdated":
      return { ...next, expiry: update.args.newExpiry };
    case "TokenRegenerated":
      return { ...next, tokenId: update.args.newTokenId };
    default:
      return state;
  }
}
