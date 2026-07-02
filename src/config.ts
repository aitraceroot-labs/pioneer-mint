import { isAddress } from "ethers";

const chainId = Number(import.meta.env.VITE_CHAIN_ID ?? "56");

function trimSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function defaultRpcUrl(targetChainId: number) {
  return targetChainId === 97
    ? "https://bsc-testnet-rpc.publicnode.com"
    : "https://bsc-rpc.publicnode.com";
}

function defaultRpcUrls(targetChainId: number) {
  return targetChainId === 97
    ? [
        "https://bsc-testnet-rpc.publicnode.com",
        "https://bsc-testnet.bnbchain.org",
        "https://bsc-testnet-dataseed.bnbchain.org",
        "https://bsc-prebsc-dataseed.bnbchain.org",
        "https://data-seed-prebsc-1-s1.binance.org:8545",
        "https://data-seed-prebsc-2-s1.binance.org:8545",
        "https://data-seed-prebsc-1-s2.binance.org:8545"
      ]
    : [
        "https://bsc-rpc.publicnode.com",
        "https://bsc-dataseed.binance.org",
        "https://bsc-dataseed1.binance.org",
        "https://bsc-dataseed2.binance.org"
      ];
}

function parseRpcUrls(value: string | undefined, targetChainId: number) {
  const urls = value
    ? value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : defaultRpcUrls(targetChainId);

  return urls.length > 0 ? urls : [defaultRpcUrl(targetChainId)];
}

function defaultExplorerUrl(targetChainId: number) {
  return targetChainId === 97 ? "https://testnet.bscscan.com" : "https://bscscan.com";
}

const rpcUrls = parseRpcUrls(import.meta.env.VITE_RPC_URL, chainId);
export const pioneerNftMediaFallbackUrl = "https://api.aitraceroot.pro/metadata-assets/pioneer-badge.gif";

export const appConfig = {
  apiBaseUrl: trimSlash(import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080"),
  publicAppUrl: trimSlash(import.meta.env.VITE_PUBLIC_APP_URL ?? window.location.origin),
  homeUrl: import.meta.env.VITE_HOME_URL ?? "https://aitraceroot.pro/",
  docsUrl: import.meta.env.VITE_DOCS_URL ?? "/",
  chainId,
  chainIdHex: `0x${chainId.toString(16)}`,
  chainName: import.meta.env.VITE_CHAIN_NAME ?? (chainId === 97 ? "BSC Testnet" : "BNB Smart Chain"),
  rpcUrl: rpcUrls[0],
  rpcUrls,
  blockExplorerUrl: trimSlash(import.meta.env.VITE_BLOCK_EXPLORER_URL ?? defaultExplorerUrl(chainId)),
  pioneerContractAddress: import.meta.env.VITE_PIONEER_CONTRACT_ADDRESS ?? "",
  pioneerShowcaseMediaUrl: import.meta.env.VITE_PIONEER_SHOWCASE_MEDIA_URL ?? "/assets/pioneer-showcase.svg",
  pioneerNftMediaUrl: import.meta.env.VITE_PIONEER_NFT_MEDIA_URL ?? pioneerNftMediaFallbackUrl
};

export function isContractConfigured() {
  return isAddress(appConfig.pioneerContractAddress);
}

export function formatAddress(address?: string | null) {
  if (!address) {
    return "Not connected";
  }
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatNumber(value?: bigint | number | null) {
  if (value === null || value === undefined) {
    return "--";
  }
  return new Intl.NumberFormat("en-US").format(Number(value));
}

export function formatGmt8Time(seconds?: bigint | number | null) {
  if (seconds === null || seconds === undefined) {
    return "--";
  }

  const timestamp = Number(seconds) * 1000;
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "--";
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(timestamp));
}
