/**
 * The Subgraph plugin describes indexing behavior for the 'ENSRoot' Datasource, in alignment with the
 * legacy ENS Subgraph indexing logic.
 */

import * as ponder from "ponder";

import {
  AnyRegistrarControllerABI,
  DatasourceNames,
  MainnetETHRegistryEvents,
  MainnetPermissionedResolverEvents,
  MainnetVerifiableFactoryProxyDeployedEvent,
} from "@ensnode/datasources";
import { buildBlockNumberRange, PluginName } from "@ensnode/ensnode-sdk";

import { createPlugin, namespaceContract } from "@/lib/plugin-helpers";
import {
  blockrangeForChain,
  chainConfigForContract,
  chainsConnectionConfigForDatasources,
  constrainBlockrange,
  getRequiredDatasources,
  mergedChainConfigForContracts,
  pickContracts,
} from "@/lib/ponder-helpers";

const pluginName = PluginName.Subgraph;

const REQUIRED_DATASOURCE_NAMES = [DatasourceNames.ENSRoot];

export default createPlugin({
  name: pluginName,
  requiredDatasourceNames: REQUIRED_DATASOURCE_NAMES,
  allDatasourceNames: REQUIRED_DATASOURCE_NAMES,
  createPonderConfig(config) {
    const {
      ensroot: { chain, contracts },
    } = getRequiredDatasources(config.namespace, REQUIRED_DATASOURCE_NAMES);

    return ponder.createConfig({
      chains: chainsConnectionConfigForDatasources(
        config.namespace,
        config.rpcConfigs,
        REQUIRED_DATASOURCE_NAMES,
      ),
      contracts: {
        [namespaceContract(pluginName, "MainnetETHRegistry")]: {
          abi: MainnetETHRegistryEvents,
          chain:
            "MainnetETHRegistry" in contracts
              ? chainConfigForContract(
                  config.chainEndBlocks,
                  chain.id,
                  contracts.MainnetETHRegistry,
                )
              : {},
        },
        [namespaceContract(pluginName, "MainnetPermissionedResolver")]: {
          abi: MainnetPermissionedResolverEvents,
          chain:
            "MainnetPermissionedResolver" in contracts && "MainnetVerifiableFactory" in contracts
              ? {
                  [chain.id.toString()]: {
                    ...constrainBlockrange(
                      blockrangeForChain(config.chainEndBlocks, chain.id),
                      buildBlockNumberRange(
                        contracts.MainnetPermissionedResolver.startBlock,
                        undefined,
                      ),
                    ),
                    address: ponder.factory({
                      address: contracts.MainnetVerifiableFactory.address,
                      event: MainnetVerifiableFactoryProxyDeployedEvent,
                      parameter: "proxyAddress",
                      ...constrainBlockrange(
                        blockrangeForChain(config.chainEndBlocks, chain.id),
                        buildBlockNumberRange(
                          contracts.MainnetVerifiableFactory.startBlock,
                          undefined,
                        ),
                      ),
                    }),
                  },
                }
              : {},
        },
        [namespaceContract(pluginName, "ENSv1RegistryOld")]: {
          chain: chainConfigForContract(
            config.chainEndBlocks,
            chain.id,
            contracts.ENSv1RegistryOld,
          ),
          abi: contracts.ENSv1RegistryOld.abi,
        },
        [namespaceContract(pluginName, "ENSv1Registry")]: {
          chain: chainConfigForContract(config.chainEndBlocks, chain.id, contracts.ENSv1Registry),
          abi: contracts.ENSv1Registry.abi,
        },
        [namespaceContract(pluginName, "BaseRegistrar")]: {
          chain: chainConfigForContract(config.chainEndBlocks, chain.id, contracts.BaseRegistrar),
          abi: contracts.BaseRegistrar.abi,
        },
        [namespaceContract(pluginName, "RegistrarController")]: {
          abi: AnyRegistrarControllerABI,
          chain: mergedChainConfigForContracts(
            config.chainEndBlocks,
            chain.id,
            pickContracts(contracts, [
              "LegacyEthRegistrarController",
              "WrappedEthRegistrarController",
              "UnwrappedEthRegistrarController",
            ]),
          ),
        },
        [namespaceContract(pluginName, "NameWrapper")]: {
          chain: chainConfigForContract(config.chainEndBlocks, chain.id, contracts.NameWrapper),
          abi: contracts.NameWrapper.abi,
        },
        // NOTE: shared (non-namespaced) Resolver definition/implementation (see plugins/shared/Resolver.ts)
        Resolver: {
          chain: chainConfigForContract(config.chainEndBlocks, chain.id, contracts.Resolver),
          abi: contracts.Resolver.abi,
        },
      },
    });
  },
});
