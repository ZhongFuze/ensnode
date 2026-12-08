import { createHash } from "node:crypto";

import { type AbiEvent, toEventSelector } from "viem";
import { describe, expect, it } from "vitest";

import { MainnetETHRegistryEvents } from "./MainnetETHRegistryEvents";
import { MainnetPermissionedResolverEvents } from "./MainnetPermissionedResolverEvents";
import { MainnetVerifiableFactoryProxyDeployedEvent } from "./MainnetVerifiableFactoryEvents";

// Fingerprints of ALL event definitions from Sourcify's verified full contract ABIs,
// checked 2026-12-07. Include parameter names, order, types, indexed flags and anonymity.
// Registry: 1/0xf60aba43e1f7f3dab1186ff03b561401c9df85e2
// Resolver implementation: 1/0x565b0f456a04ac9b48758190e90030623cff57c5
// https://sourcify.dev/server/v2/contract/{chainId}/{address}?fields=abi
function fingerprint(abi: readonly AbiEvent[]) {
  const canonical = abi
    .map((event) => ({
      name: event.name,
      anonymous: event.anonymous ?? false,
      inputs: event.inputs.map((input) => ({
        name: input.name,
        type: input.type,
        indexed: input.indexed ?? false,
      })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

describe("verified mainnet ENSv2 event ABI coverage", () => {
  it("covers all 16 ETH Registry events exactly", () => {
    expect(MainnetETHRegistryEvents).toHaveLength(16);
    expect(fingerprint(MainnetETHRegistryEvents)).toBe(
      "01ebc67efc4d375a8f9e98ffa1c8d34be2369795ecd987c0c1c2f5833af6089b",
    );
  });
  it("covers all 14 Permissioned Resolver implementation events exactly", () => {
    expect(MainnetPermissionedResolverEvents).toHaveLength(14);
    expect(fingerprint(MainnetPermissionedResolverEvents)).toBe(
      "990cd14a39d2906c21158d62413f8299ef89e0bbe044660b2e3f759f9382642a",
    );
  });
  it("matches VerifiableFactory ProxyDeployed event selector on mainnet", () => {
    expect(toEventSelector(MainnetVerifiableFactoryProxyDeployedEvent)).toBe(
      "0x0a2c575ff341b41da136c9ccae74ec230a927a024d18f0dccf46d123f28f5f54",
    );
  });
});
