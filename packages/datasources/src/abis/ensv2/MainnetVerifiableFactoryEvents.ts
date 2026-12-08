// ENS: Verifiable Factory ProxyDeployed event ABI
// https://etherscan.io/address/0x77510ba162dfea3d8989e3f0928a691b345730d2
export const MainnetVerifiableFactoryProxyDeployedEvent = {
  anonymous: false,
  inputs: [
    {
      indexed: true,
      internalType: "address",
      name: "sender",
      type: "address",
    },
    {
      indexed: true,
      internalType: "address",
      name: "proxyAddress",
      type: "address",
    },
    {
      indexed: false,
      internalType: "uint256",
      name: "salt",
      type: "uint256",
    },
    {
      indexed: false,
      internalType: "address",
      name: "implementation",
      type: "address",
    },
  ],
  name: "ProxyDeployed",
  type: "event",
} as const;
