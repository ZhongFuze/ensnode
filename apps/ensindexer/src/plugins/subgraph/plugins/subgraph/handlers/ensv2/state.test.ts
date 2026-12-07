import { makeStorageId, type TokenId } from "enssdk";
import { keccak256, stringToHex, zeroAddress } from "viem";
import { namehash } from "viem/ens";
import { describe, expect, it } from "vitest";

import { type DomainState, emptyRecordValues, reduceDomain, reduceRecord } from "./state";

const owner = "0xb86ff7e3f4e6186dfd25cff40605441d0c0481c4";
const resolver = "0x6a2fefe2858d229d59bc91f10198298f5def056f";
const labelHash = keccak256(stringToHex("zmjjkk"));
const tokenId = BigInt(labelHash) & ~0xffffffffn;
const state: DomainState = {
  lastEventId: "initial",
  chainId: 1,
  registry: "0xf60aba43e1f7f3dab1186ff03b561401c9df85e2",
  storageId: tokenId,
  tokenId,
  owner,
  resolver,
  subregistry: resolver,
  registered: true,
  expiry: 100n,
  updatedAt: 1n,
};

describe("mainnet ENSv2 state", () => {
  it("resets old resolver pointers on registration and derives node from labelHash", () => {
    expect(
      reduceDomain(
        state,
        {
          eventName: "LabelRegistered",
          args: {
            tokenId,
            labelHash,
            label: "zmjjkk",
            owner,
            expiry: 1812021191n,
            sender: owner,
          },
        },
        200n,
      ),
    ).toMatchObject({
      node: namehash("zmjjkk.eth"),
      owner,
      expiry: 1812021191n,
      resolver: zeroAddress,
      subregistry: zeroAddress,
      registered: true,
    });
  });

  it("keeps regenerated token IDs on the same storage key", () => {
    const newTokenId = tokenId + 1n;
    expect(makeStorageId(newTokenId as TokenId)).toBe(makeStorageId(tokenId as TokenId));
    expect(
      reduceDomain(
        state,
        { eventName: "TokenRegenerated", args: { oldTokenId: tokenId, newTokenId } },
        2n,
      ),
    ).toMatchObject({ storageId: tokenId, tokenId: newTokenId, resolver });
  });

  it("deactivates an unregistered name", () => {
    expect(
      reduceDomain(
        state,
        { eventName: "LabelUnregistered", args: { tokenId, sender: owner } },
        99n,
      ),
    ).toMatchObject({ registered: false, owner: zeroAddress, expiry: 99n });
  });

  it("keeps multicoin addresses separate and preserves explicit empty values", () => {
    let values = reduceRecord(emptyRecordValues(), {
      eventName: "AddressUpdated",
      args: {
        recordId: 2n,
        coinType: 2147492101n,
        addressBytes: owner,
      },
    });
    values = reduceRecord(values, {
      eventName: "AddressUpdated",
      args: {
        recordId: 2n,
        coinType: 60n,
        addressBytes: "0x",
      },
    });
    expect(values.addresses).toEqual({ "2147492101": owner, "60": "0x" });
  });

  it("updates text by key without mutating the previous record", () => {
    const before = emptyRecordValues();
    const after = reduceRecord(before, {
      eventName: "TextUpdated",
      args: {
        recordId: 2n,
        keyHash: keccak256(stringToHex("com.twitter")),
        key: "com.twitter",
        value: "zzefuzze",
      },
    });
    expect(before.texts).toEqual({});
    expect(after.texts).toEqual({ "com.twitter": "zzefuzze" });
  });
});
