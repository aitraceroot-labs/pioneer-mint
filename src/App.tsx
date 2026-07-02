import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Link2,
  LogOut,
  Loader2,
  RefreshCcw,
  ShieldCheck,
  UserRound,
  Wallet
} from "lucide-react";
import {
  BrowserProvider,
  Contract,
  getAddress,
  Interface,
  isAddress,
  JsonRpcProvider,
  ZeroAddress
} from "ethers";
import type { Eip1193Provider as EthersEip1193Provider, Log, LogDescription } from "ethers";
import type { WalletClient } from "viem";
import { useAccount, useDisconnect, useSignMessage, useSwitchChain, useWalletClient } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  createLoginNonce,
  createPioneerMintAuthorization,
  createPioneerMintRecord,
  getReferralInvitees,
  getReferralProfile,
  getPioneerStatus,
  MintAuthorizationResponse,
  ReferralInviteesResponse,
  ReferralProfileResponse,
  verifyLogin
} from "./api";
import {
  appConfig,
  formatAddress,
  formatGmt8Time,
  formatNumber,
  isContractConfigured,
  pioneerNftMediaFallbackUrl
} from "./config";
import { pioneerBadgeAbi } from "./contract";

type Phase = "idle" | "connecting" | "authorizing" | "confirming" | "minting";
type StepStatus = "pending" | "active" | "done" | "error";

type ChainState = {
  loading: boolean;
  loaded: boolean;
  totalMinted: bigint | null;
  mintStartTime: bigint | null;
  mintEndTime: bigint | null;
  mintClosed: boolean;
  paused: boolean;
  hasClaimed: boolean;
  collectionName: string;
  collectionSymbol: string;
};

const pioneerRevertMessages: Record<string, string> = {
  "0x646cf558": "This wallet has already minted the Pioneer Badge.",
  "0x9508f1f2": "Mint authorization was already used. Request a new authorization and try again.",
  "0x42fd4384": "Mint authorization signer is invalid. Refresh and try again.",
  "0x0f05f5bf": "Mint authorization expired. Request a new authorization and try again.",
  "0x589ed34b": "Mint is closed.",
  "0x06290e4e": "Mint has not started.",
  "0x7c745e45": "Mint window has ended."
};

const initialChainState: ChainState = {
  loading: false,
  loaded: false,
  totalMinted: null,
  mintStartTime: null,
  mintEndTime: null,
  mintClosed: false,
  paused: false,
  hasClaimed: false,
  collectionName: "Pioneer Badge",
  collectionSymbol: "PIONEER"
};

const faqItems = [
  {
    question: "What is the Pioneer Badge?",
    answer:
      "The Pioneer Badge is the public free-mint NFT. It has no invite requirement, and each wallet can mint once."
  },
  {
    question: "How do I receive the Advocate Badge?",
    answer:
      "The Advocate Badge is earned through referrals. A wallet becomes eligible after 10 unique invited wallets visit through its invite link, connect wallet, sign in, and bind the referral relationship. Eligible wallets are airdropped automatically at 00:00 GMT+8, and the same wallet will not receive it twice."
  },
  {
    question: "How do I receive the Builder Badge?",
    answer:
      "The Builder Badge cannot be minted by users. It is issued only by the platform through owner or admin airdrops for ecosystem builders, core contributors, and long-term project supporters. Each wallet can receive it once."
  }
];

function getProviderMessage(error: unknown) {
  let serialized = "";
  try {
    serialized = JSON.stringify(error);
  } catch {
    serialized = "";
  }

  const revertSelector = getPioneerRevertSelector(error, serialized);
  if (revertSelector && pioneerRevertMessages[revertSelector]) {
    return pioneerRevertMessages[revertSelector];
  }

  if (
    serialized.includes("RPC endpoint not found") ||
    serialized.includes('"httpStatus":521') ||
    serialized.includes("eth_blockNumber")
  ) {
    return `Wallet RPC endpoint is unavailable. If this persists, set ${appConfig.chainName} RPC to ${appConfig.rpcUrl} in wallet network settings.`;
  }

  if (
    serialized.includes("estimateGas") ||
    serialized.includes("CALL_EXCEPTION") ||
    serialized.includes("missing revert data")
  ) {
    return "Mint transaction could not be prepared. Refresh status and try again. If this persists, reconnect the wallet.";
  }

  if (serialized.includes("-32002") || serialized.includes("request already pending")) {
    return "A wallet request is already pending. Open your wallet and finish or cancel the pending request, then try again.";
  }

  if (getProviderCode(error) === 4001) {
    return "Wallet request was rejected.";
  }

  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && error && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "Unknown error";
}

function getPioneerRevertSelector(error: unknown, serialized?: string) {
  const values: string[] = [];
  const knownSelectors = Object.keys(pioneerRevertMessages);

  function collect(value: unknown) {
    if (!value || typeof value !== "object") {
      return;
    }

    const record = value as Record<string, unknown>;
    for (const key of ["data", "reason"]) {
      const item = record[key];
      if (typeof item === "string") {
        values.push(item);
      }
    }

    for (const key of ["error", "revert", "info", "cause"]) {
      collect(record[key]);
    }
  }

  collect(error);

  for (const value of values) {
    const normalizedValue = value.toLowerCase();
    const selector = knownSelectors.find((knownSelector) => normalizedValue.startsWith(knownSelector));
    if (selector) {
      return selector;
    }
  }

  if (serialized) {
    const normalizedSerialized = serialized.toLowerCase();
    const selector = knownSelectors.find((knownSelector) => normalizedSerialized.includes(knownSelector));
    if (selector) {
      return selector;
    }
  }

  return null;
}

function isPioneerAlreadyClaimedError(error: unknown) {
  return getPioneerRevertSelector(error) === "0x646cf558";
}

function isPioneerAuthorizationAlreadyUsedError(error: unknown) {
  return getPioneerRevertSelector(error) === "0x9508f1f2";
}

function getProviderCode(error: unknown) {
  if (typeof error === "object" && error && "code" in error) {
    return Number((error as { code: unknown }).code);
  }
  return undefined;
}

function readReferralCode() {
  const url = new URL(window.location.href);
  const queryRef = url.searchParams.get("ref") || url.searchParams.get("re") || url.searchParams.get("referral_code");
  if (queryRef) {
    return normalizeVisibleReferralCode(queryRef);
  }

  const inviteMatch = url.pathname.match(/\/invite\/([^/]+)/i);
  return inviteMatch?.[1] ? normalizeVisibleReferralCode(inviteMatch[1]) : null;
}

function normalizeVisibleReferralCode(referralCode: string) {
  return referralCode.trim().toUpperCase();
}

async function copyTextToClipboard(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function getAccessTokenKey(walletAddress: string) {
  return `pioneer_access_token:${walletAddress.toLowerCase()}`;
}

async function walletClientToSigner(walletClient: WalletClient) {
  if (!walletClient.account) {
    throw new Error("Wallet account not found.");
  }

  const provider = new BrowserProvider(walletClient.transport as unknown as EthersEip1193Provider, {
    chainId: walletClient.chain?.id ?? appConfig.chainId,
    name: walletClient.chain?.name ?? appConfig.chainName
  });
  return provider.getSigner(walletClient.account.address);
}

function waitForUiUpdate() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0));
}

function withTimeout<T>(promise: Promise<T>, message: string, timeoutMs = 45000) {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timeoutId));
  });
}

async function staticCallPioneerMint(
  contractAddress: string,
  nonce: bigint,
  deadline: bigint,
  signature: string,
  walletAddress: string
) {
  let lastError: unknown = null;

  for (const rpcUrl of appConfig.rpcUrls) {
    try {
      const readProvider = new JsonRpcProvider(rpcUrl, appConfig.chainId, { staticNetwork: true });
      const readContract = new Contract(contractAddress, pioneerBadgeAbi, readProvider);
      return await withTimeout(
        readContract.mint.staticCall(nonce, deadline, signature, {
          from: walletAddress
        }),
        `RPC timed out at ${rpcUrl}.`,
        15000
      );
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error("No RPC endpoint could prepare the mint transaction.");
}

function stepStatus(done: boolean, active: boolean, hasError: boolean): StepStatus {
  if (done) {
    return "done";
  }
  if (hasError) {
    return "error";
  }
  if (active) {
    return "active";
  }
  return "pending";
}

function StatusLabel({ status }: { status: StepStatus }) {
  return <span className={`step-state step-state--${status}`}>{status}</span>;
}

function StatRow({
  icon,
  label,
  value,
  accent,
  href
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  accent?: boolean;
  href?: string;
}) {
  return (
    <div className="stat-row">
      <div className="stat-label">
        {icon}
        <span>{label}</span>
      </div>
      <div className={accent ? "stat-value stat-value--accent" : "stat-value"}>
        {href ? (
          <a href={href} target="_blank" rel="noreferrer">
            {value}
            <ExternalLink size={15} strokeWidth={1.9} />
          </a>
        ) : (
          value
        )}
      </div>
    </div>
  );
}

function MintApp() {
  const referralInputRef = useRef<HTMLInputElement | null>(null);
  const pendingConnectAuthRef = useRef(false);
  const { address: connectedAddress, chainId, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { disconnect } = useDisconnect();
  const { signMessageAsync } = useSignMessage();
  const { switchChainAsync } = useSwitchChain();
  const { data: walletClient } = useWalletClient();
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [chainState, setChainState] = useState<ChainState>(initialChainState);
  const [authorization, setAuthorization] = useState<MintAuthorizationResponse | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [mintedTokenId, setMintedTokenId] = useState<string | null>(null);
  const [referralProfile, setReferralProfile] = useState<ReferralProfileResponse | null>(null);
  const [referralInvitees, setReferralInvitees] = useState<ReferralInviteesResponse["items"]>([]);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const isWalletAuthenticated = Boolean(walletAddress && accessToken);
  const displayReferralUrl = useMemo(() => {
    if (!referralProfile?.referral_code) {
      return null;
    }

    return `${window.location.origin}/?ref=${encodeURIComponent(referralProfile.referral_code)}`;
  }, [referralProfile?.referral_code]);

  const copyReferralLink = useCallback(async () => {
    const referralUrl = displayReferralUrl ?? referralProfile?.referral_url;
    if (!referralUrl) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    const copied = await copyTextToClipboard(referralUrl);
    if (copied) {
      setSuccessMessage("Referral link copied.");
      return;
    }

    referralInputRef.current?.focus();
    referralInputRef.current?.select();
    setErrorMessage("Copy failed. Long press the selected link to copy.");
  }, [displayReferralUrl, referralProfile?.referral_url]);

  const effectiveContractAddress = useMemo(() => {
    if (isContractConfigured()) {
      return appConfig.pioneerContractAddress;
    }
    if (authorization?.contract_address && isAddress(authorization.contract_address)) {
      return authorization.contract_address;
    }
    return "";
  }, [authorization]);

  const contractExplorerUrl = effectiveContractAddress
    ? `${appConfig.blockExplorerUrl}/address/${effectiveContractAddress}`
    : undefined;
  const txExplorerUrl = txHash ? `${appConfig.blockExplorerUrl}/tx/${txHash}` : undefined;

  const refreshContractState = useCallback(
    async (wallet?: string | null, contractAddressOverride?: string) => {
      const contractAddress = contractAddressOverride || effectiveContractAddress || appConfig.pioneerContractAddress;
      if (!isAddress(contractAddress)) {
        setChainState((current) => ({ ...current, loading: false, loaded: false }));
        return;
      }

      setChainState((current) => ({ ...current, loading: true }));

      let lastError: unknown = null;
      try {
        const status = await getPioneerStatus(wallet ? accessToken : null);
        setChainState({
          loading: false,
          loaded: true,
          totalMinted: BigInt(status.total_minted),
          mintStartTime: BigInt(status.mint_start_time),
          mintEndTime: BigInt(status.mint_end_time),
          mintClosed: status.mint_closed,
          paused: status.paused,
          hasClaimed: status.has_claimed,
          collectionName: status.collection_name,
          collectionSymbol: status.collection_symbol
        });
        return;
      } catch (error) {
        lastError = error;
      }

      for (const rpcUrl of appConfig.rpcUrls) {
        try {
          const provider = new JsonRpcProvider(rpcUrl, appConfig.chainId);
          const contract = new Contract(contractAddress, pioneerBadgeAbi, provider);

          const [totalMinted, mintStartTime, mintEndTime, mintClosed, paused, collectionName, collectionSymbol] =
            await Promise.all([
              contract.totalMinted() as Promise<bigint>,
              contract.mintStartTime() as Promise<bigint>,
              contract.mintEndTime() as Promise<bigint>,
              contract.mintClosed() as Promise<boolean>,
              contract.paused() as Promise<boolean>,
              contract.name() as Promise<string>,
              contract.symbol() as Promise<string>
            ]);

          const hasClaimed = wallet ? await (contract.hasClaimed(wallet) as Promise<boolean>) : false;

          setChainState({
            loading: false,
            loaded: true,
            totalMinted,
            mintStartTime,
            mintEndTime,
            mintClosed,
            paused,
            hasClaimed,
            collectionName,
            collectionSymbol
          });
          return;
        } catch (error) {
          lastError = error;
        }
      }

      setChainState((current) => ({ ...current, loading: false, loaded: false }));
      setErrorMessage(getProviderMessage(lastError));
    },
    [accessToken, effectiveContractAddress]
  );

  const refreshReferralProfile = useCallback(async (token: string) => {
    const [profile, invitees] = await Promise.all([getReferralProfile(token), getReferralInvitees(token)]);
    setReferralProfile(profile);
    setReferralInvitees(invitees.items);
  }, []);

  const authenticateWallet = useCallback(async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setPhase("connecting");

    if (!connectedAddress) {
      throw new Error("No wallet account returned.");
    }

    const address = getAddress(connectedAddress);
    localStorage.removeItem(getAccessTokenKey(address));

    const nonceResponse = await createLoginNonce(address);
    const signature = await withTimeout(
      signMessageAsync({ message: nonceResponse.message }),
      "Wallet signature request timed out. Open your wallet and clear any pending requests, then try again."
    );
    const verifyResponse = await verifyLogin(address, nonceResponse.nonce, signature, referralCode);

    setWalletAddress(address);
    setAccessToken(verifyResponse.access_token);
    await refreshReferralProfile(verifyResponse.access_token);
    setSuccessMessage("Wallet signature verified.");
    setPhase("idle");
    void refreshContractState(address);

    return { address, token: verifyResponse.access_token };
  }, [connectedAddress, referralCode, refreshContractState, refreshReferralProfile, signMessageAsync]);

  const connectWallet = useCallback(async () => {
    try {
      if (!isConnected || !connectedAddress) {
        if (!openConnectModal) {
          throw new Error("Wallet connector is not ready. Refresh and try again.");
        }
        pendingConnectAuthRef.current = true;
        openConnectModal();
        return;
      }
      await authenticateWallet();
    } catch (error) {
      if (!walletAddress || !accessToken) {
        setWalletAddress(null);
        setAccessToken(null);
      }
      setAuthorization(null);
      setSuccessMessage(null);
      setPhase("idle");
      setErrorMessage(getProviderMessage(error));
    }
  }, [accessToken, authenticateWallet, connectedAddress, isConnected, openConnectModal, walletAddress]);

  const disconnectWallet = useCallback(() => {
    if (walletAddress) {
      localStorage.removeItem(getAccessTokenKey(walletAddress));
    }

    setWalletAddress(null);
    setAccessToken(null);
    setAuthorization(null);
    setTxHash(null);
    setMintedTokenId(null);
    setReferralProfile(null);
    setReferralInvitees([]);
    setSuccessMessage(null);
    setErrorMessage(null);
    setPhase("idle");
    setChainState((current) => ({ ...current, hasClaimed: false }));
    disconnect();
  }, [disconnect, walletAddress]);

  const mintPioneerBadge = useCallback(async () => {
    try {
      setErrorMessage(null);
      setSuccessMessage(null);

      let activeAddress = walletAddress;
      let activeToken = accessToken;
      if (!activeAddress || !activeToken) {
        setErrorMessage("Connect and sign wallet first.");
        return;
      }

      setPhase("authorizing");
      const mintAuthorization = await createPioneerMintAuthorization(activeToken);
      if (!isAddress(mintAuthorization.contract_address)) {
        throw new Error("Backend returned an invalid contract address.");
      }

      setAuthorization(mintAuthorization);
      setPhase("confirming");
      await waitForUiUpdate();

      if (chainId !== appConfig.chainId) {
        await switchChainAsync({ chainId: appConfig.chainId });
      }
      if (!walletClient) {
        throw new Error("Wallet client not ready. Reconnect wallet and try again.");
      }

      const signer = await walletClientToSigner(walletClient);
      const signerAddress = getAddress(await signer.getAddress());
      if (signerAddress.toLowerCase() !== activeAddress.toLowerCase()) {
        localStorage.removeItem(getAccessTokenKey(activeAddress));
        setWalletAddress(null);
        setAccessToken(null);
        setAuthorization(null);
        throw new Error("Wallet account changed. Connect and sign again before minting.");
      }

      const mintNonce = BigInt(mintAuthorization.nonce);
      const mintDeadline = BigInt(mintAuthorization.deadline);
      await staticCallPioneerMint(
        mintAuthorization.contract_address,
        mintNonce,
        mintDeadline,
        mintAuthorization.signature,
        signerAddress
      );

      const contract = new Contract(mintAuthorization.contract_address, pioneerBadgeAbi, signer);
      const tx = await contract.mint(mintNonce, mintDeadline, mintAuthorization.signature, {
        gasLimit: 250000n
      });

      setTxHash(tx.hash);
      setPhase("minting");
      const receipt = await tx.wait();
      const transferInterface = new Interface(pioneerBadgeAbi);
      const mintedTransfer = receipt?.logs
        .map((log: Log): LogDescription | null => {
          try {
            return transferInterface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((event: LogDescription | null) => {
          if (!event || event.name !== "Transfer") {
            return false;
          }
          const from = String(event.args[0]).toLowerCase();
          const to = String(event.args[1]).toLowerCase();
          return from === ZeroAddress.toLowerCase() && to === activeAddress?.toLowerCase();
        });

      const confirmedTokenId = mintedTransfer ? String(mintedTransfer.args[2]) : null;
      if (confirmedTokenId) {
        setMintedTokenId(confirmedTokenId);
      }

      try {
        await createPioneerMintRecord(activeToken, tx.hash, confirmedTokenId);
      } catch {
      }
      await refreshContractState(activeAddress, mintAuthorization.contract_address);
      setSuccessMessage("Pioneer Badge minted on-chain.");
      setPhase("idle");
    } catch (error) {
      setPhase("idle");
      if (isPioneerAlreadyClaimedError(error)) {
        setChainState((current) => ({ ...current, hasClaimed: true }));
        if (walletAddress) {
          void refreshContractState(walletAddress);
        }
      }
      if (isPioneerAuthorizationAlreadyUsedError(error)) {
        setAuthorization(null);
      }
      setErrorMessage(getProviderMessage(error));
    }
  }, [accessToken, chainId, refreshContractState, switchChainAsync, walletAddress, walletClient]);

  const mintDisabled =
    phase !== "idle" ||
    chainState.loading ||
    chainState.hasClaimed ||
    chainState.paused ||
    chainState.mintClosed ||
    !chainState.loaded ||
    (!isContractConfigured() && !authorization?.contract_address);

  const primaryDisabled = isWalletAuthenticated ? mintDisabled : phase !== "idle";

  const primaryLabel = useMemo(() => {
    if (phase === "connecting") {
      return "Awaiting Signature";
    }
    if (!walletAddress || !accessToken) {
      return "Connect Wallet";
    }
    if (phase === "authorizing") {
      return "Requesting Authorization";
    }
    if (phase === "confirming") {
      return "Confirm in Wallet";
    }
    if (phase === "minting") {
      return "Minting On-Chain";
    }
    if (chainState.loading) {
      return "Loading Contract";
    }
    if (!chainState.loaded) {
      return "Contract Status Unknown";
    }
    if (chainState.hasClaimed) {
      return "Already Minted";
    }
    if (chainState.paused) {
      return "Mint Paused";
    }
    if (chainState.mintClosed) {
      return "Mint Closed";
    }
    if (walletAddress && !accessToken) {
      return "Retry Wallet Login";
    }
    return "Mint Pioneer Badge";
  }, [
    accessToken,
    chainState.hasClaimed,
    chainState.loaded,
    chainState.loading,
    chainState.mintClosed,
    chainState.paused,
    phase,
    walletAddress
  ]);

  const mintWindowState = chainState.paused
    ? "PAUSED"
    : chainState.mintClosed
      ? "CLOSED"
      : chainState.loading
        ? "LOADING"
        : !isContractConfigured() && !authorization?.contract_address
          ? "NOT CONFIGURED"
          : chainState.loaded
        ? "ACTIVE"
            : "UNKNOWN";

  const steps = useMemo(
    () => [
      {
        index: "01",
        title: "Wallet Signature",
        description: isWalletAuthenticated ? formatAddress(walletAddress) : "Sign a message to verify wallet ownership.",
        status: stepStatus(Boolean(accessToken), phase === "connecting", Boolean(errorMessage && phase === "idle"))
      },
      {
        index: "02",
        title: "Mint Authorization",
        description: authorization
          ? `Authorization expires at ${formatGmt8Time(authorization.deadline)} GMT+8.`
          : "Get mint authorization signed by the platform.",
        status: stepStatus(Boolean(authorization), phase === "authorizing", false)
      },
      {
        index: "03",
        title: "Mint Transaction",
        description:
          phase === "confirming"
            ? "Confirm the mint transaction in your wallet."
            : txHash
              ? mintedTokenId
                ? `Token #${mintedTokenId} confirmed.`
                : formatAddress(txHash)
              : "Submit mint transaction to the Pioneer Badge contract.",
        status: stepStatus(Boolean(chainState.hasClaimed || mintedTokenId), phase === "confirming" || phase === "minting", false)
      }
    ],
    [accessToken, authorization, chainState.hasClaimed, errorMessage, isWalletAuthenticated, mintedTokenId, phase, txHash, walletAddress]
  );

  useEffect(() => {
    const syncReferralCode = () => {
      setReferralCode(readReferralCode());
    };

    syncReferralCode();
    window.addEventListener("popstate", syncReferralCode);

    return () => {
      window.removeEventListener("popstate", syncReferralCode);
    };
  }, []);

  useEffect(() => {
    void refreshContractState(walletAddress);
  }, [chainId, refreshContractState, walletAddress]);

  useEffect(() => {
    if (!isConnected || !connectedAddress) {
      if (walletAddress || accessToken) {
        setWalletAddress(null);
        setAccessToken(null);
        setReferralProfile(null);
        setReferralInvitees([]);
        setAuthorization(null);
        setTxHash(null);
        setMintedTokenId(null);
        setPhase("idle");
        setChainState((current) => ({ ...current, hasClaimed: false }));
      }
      return;
    }

    const address = getAddress(connectedAddress);
    const isSameAddress = walletAddress?.toLowerCase() === address.toLowerCase();
    if (!isSameAddress && (walletAddress || accessToken)) {
      setWalletAddress(null);
      setAccessToken(null);
      setReferralProfile(null);
      setReferralInvitees([]);
      setAuthorization(null);
      setTxHash(null);
      setMintedTokenId(null);
      setPhase("idle");
      setSuccessMessage("Wallet address changed. Connect and sign again.");
      void refreshContractState(address);
    }

    if (pendingConnectAuthRef.current && phase === "idle") {
      pendingConnectAuthRef.current = false;
      void connectWallet();
    }
  }, [accessToken, connectWallet, connectedAddress, isConnected, phase, refreshContractState, walletAddress]);

  return (
    <main className="app-shell">
      <div className="ambient ambient--cyan" />
      <div className="ambient ambient--violet" />

      <header className="site-header">
        <a className="brand" href="https://aitraceroot.pro/" aria-label="AiTraceRoot home">
          <span className="brand-mark">A</span>
          <span className="brand-text">AiTraceRoot</span>
        </a>
        <nav className="nav-links" aria-label="Primary navigation">
          <a href={appConfig.homeUrl}>Home</a>
        </nav>
        <div className="wallet-controls">
          <button className="header-wallet" type="button" onClick={connectWallet} disabled={phase !== "idle"}>
            {phase === "connecting" && !isWalletAuthenticated ? (
              <Loader2 className="spin" size={18} />
            ) : (
              <Wallet size={18} strokeWidth={1.9} />
            )}
            <span>
              {walletAddress
                ? formatAddress(walletAddress)
                : connectedAddress
                  ? formatAddress(connectedAddress)
                  : phase === "connecting"
                    ? "Signing"
                    : "Connect Wallet"}
            </span>
          </button>
          {isConnected && (
            <button className="disconnect-wallet" type="button" onClick={disconnectWallet} aria-label="Disconnect wallet">
              <LogOut size={17} strokeWidth={1.9} />
              <span>Disconnect</span>
            </button>
          )}
        </div>
      </header>

      <section className="mint-panel">
        <div className="mint-panel__grid">
          <div className="mint-copy">
            <h1>Pioneer Badge Free Mint</h1>
            <p>Claim one Pioneer Badge per wallet on BSC.</p>

            {referralCode && (
              <div className="referral-capture" aria-label="Referral link detected">
                <div className="referral-capture__icon">
                  <Link2 size={18} strokeWidth={1.9} />
                </div>
                <div className="referral-capture__body">
                  <strong>
                    {referralProfile?.inviter_address ? "Referral binding confirmed" : "Referral link detected"}
                  </strong>
                  <small>Invite code: {referralCode}</small>
                  <span>
                    {referralProfile?.inviter_address
                      ? `Bound to inviter ${formatAddress(referralProfile.inviter_address)}.`
                      : "Connect wallet and sign once to bind this invite relationship."}
                  </span>
                </div>
              </div>
            )}

            <div className="action-stack">
              <button
                className="primary-action"
                type="button"
                onClick={isWalletAuthenticated ? mintPioneerBadge : connectWallet}
                disabled={primaryDisabled}
              >
                {phase !== "idle" ? <Loader2 className="spin" size={19} /> : <Wallet size={19} strokeWidth={1.9} />}
                <span>{primaryLabel}</span>
              </button>

              <button
                className="secondary-action"
                type="button"
                onClick={() => refreshContractState(walletAddress)}
                disabled={chainState.loading}
              >
                <RefreshCcw className={chainState.loading ? "spin" : undefined} size={18} strokeWidth={1.9} />
                <span>Refresh Status</span>
              </button>
            </div>

            {isWalletAuthenticated && referralProfile && (
              <section className="referral-card" aria-label="Referral profile">
                <div className="referral-card__header">
                  <div>
                    <span className="eyebrow">Invite Dashboard</span>
                    <strong>Your referral link</strong>
                    <small>Code: {referralProfile.referral_code}</small>
                  </div>
                  <div className="referral-card__count">
                    <span>{referralProfile.total_invitees}</span>
                    <small>Total Invites</small>
                  </div>
                </div>
                <div className="referral-link-row">
                  <input
                    ref={referralInputRef}
                    aria-label="Your referral link"
                    readOnly
                    value={displayReferralUrl ?? referralProfile.referral_url}
                  />
                  <button type="button" onClick={copyReferralLink}>
                    <Copy size={16} strokeWidth={2} />
                    Copy Link
                  </button>
                </div>
                <div className="referral-card__body">
                  <div className="referral-progress">
                    <span>
                      Advocate Badge status:{" "}
                      <strong>
                        {referralProfile.advocate_airdropped
                          ? "Airdropped"
                          : referralProfile.advocate_eligible
                            ? "Eligible"
                            : `${Math.max(0, 10 - referralProfile.total_invitees)} invites remaining`}
                      </strong>
                    </span>
                    <div className="progress-track">
                      <span style={{ width: `${Math.min(100, (referralProfile.total_invitees / 10) * 100)}%` }} />
                    </div>
                    <small>{Math.min(referralProfile.total_invitees, 10)} / 10 signed wallet referrals counted.</small>
                    {referralProfile.inviter_address && (
                      <small>Bound inviter: {formatAddress(referralProfile.inviter_address)}</small>
                    )}
                  </div>
                </div>
                <div className="invitee-list">
                  <span>Recent Invitees</span>
                  {referralInvitees.length === 0 ? (
                    <small>No invitees yet.</small>
                  ) : (
                    referralInvitees.slice(0, 5).map((invitee) => (
                      <small key={invitee.invitee_address}>
                        {formatAddress(invitee.invitee_address)} · {new Date(invitee.bound_at).toLocaleString()}
                      </small>
                    ))
                  )}
                </div>
              </section>
            )}

            {(errorMessage || successMessage) && (
              <div className={errorMessage ? "message message--error" : "message message--success"}>
                {errorMessage ? <AlertTriangle size={18} /> : <Check size={18} />}
                <span>{errorMessage || successMessage}</span>
              </div>
            )}
          </div>

          <div className="badge-zone">
            <div className="badge-media-frame">
              <div className="badge-platform" />
              <img
                src={appConfig.pioneerShowcaseMediaUrl}
                alt="Pioneer Badge NFT artwork"
                onError={(event) => {
                  const image = event.currentTarget;
                  if (image.src !== appConfig.pioneerNftMediaUrl) {
                    image.src = appConfig.pioneerNftMediaUrl || pioneerNftMediaFallbackUrl;
                  }
                }}
              />
            </div>
            <div className="stats-panel">
              <StatRow icon={<Database size={21} />} label="Total Minted" value={formatNumber(chainState.totalMinted)} />
              <StatRow
                icon={<CalendarDays size={21} />}
                label="Mint Window"
                value={
                  <span className="window-value">
                    {formatGmt8Time(chainState.mintStartTime)}
                    <span>--</span>
                    {formatGmt8Time(chainState.mintEndTime)}
                    <strong>{mintWindowState}</strong>
                  </span>
                }
              />
              <StatRow
                icon={<UserRound size={21} />}
                label="Wallet Status"
                value={chainState.hasClaimed ? "Minted" : isWalletAuthenticated ? "Not Minted" : "Not Connected"}
                accent={!chainState.hasClaimed}
              />
              <StatRow
                icon={<FileText size={21} />}
                label="Contract"
                value={effectiveContractAddress ? formatAddress(effectiveContractAddress) : "Not configured"}
                href={contractExplorerUrl}
              />
              {txExplorerUrl && (
                <StatRow icon={<ExternalLink size={21} />} label="Mint Tx" value={formatAddress(txHash)} href={txExplorerUrl} />
              )}
            </div>
          </div>
        </div>

        <section className="status-console" aria-label="Mint status">
          <div className="console-heading">
            <span>Mint Status</span>
            <button type="button" onClick={() => refreshContractState(walletAddress)} disabled={chainState.loading}>
              <RefreshCcw className={chainState.loading ? "spin" : undefined} size={16} />
              Refresh
            </button>
          </div>

          <div className="steps">
            {steps.map((step) => (
              <div className="step-row" key={step.index}>
                <span className="step-index">{step.index}</span>
                <span className={`step-dot step-dot--${step.status}`} />
                <span className="step-title">{step.title}</span>
                <span className="step-description">{step.description}</span>
                <StatusLabel status={step.status} />
              </div>
            ))}
          </div>
        </section>

        <section className="faq-section" aria-label="NFT FAQ">
          <div className="faq-heading">
            <span>NFT FAQ</span>
          </div>
          <div className="faq-list">
            {faqItems.map((item) => (
              <details className="faq-item" key={item.question}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}

function App() {
  return <MintApp />;
}

export default App;
