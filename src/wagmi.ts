import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, tokenPocketWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import type { WalletList } from "@rainbow-me/rainbowkit";
import { createConfig, fallback, http } from "wagmi";
import { bsc } from "wagmi/chains";
import { appConfig } from "./config";

const walletConnectProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim();
const walletConnectWallets = walletConnectProjectId
  ? [metaMaskWallet, tokenPocketWallet, coinbaseWallet, walletConnectWallet]
  : [];

const wallets: WalletList = [
  {
    groupName: "Wallets",
    wallets: [injectedWallet, ...walletConnectWallets]
  }
];

const connectors = connectorsForWallets(wallets, {
  appName: "AiTraceRoot",
  projectId: walletConnectProjectId || "walletconnect-disabled"
});

export const wagmiConfig = createConfig({
  chains: [bsc],
  connectors,
  transports: {
    [bsc.id]: fallback(appConfig.rpcUrls.map((rpcUrl) => http(rpcUrl)))
  },
  ssr: false
});
