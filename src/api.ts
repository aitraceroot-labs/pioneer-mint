import { appConfig } from "./config";

const API_TIMEOUT_MS = 20000;
const API_RETRY_DELAYS_MS = [700, 1600];

type NonceResponse = {
  nonce: string;
  message: string;
  expires_at: string;
};

type VerifyResponse = {
  access_token: string;
  user: {
    wallet_address: string;
    referral_code: string;
    referral_url: string;
    qr_payload: string;
  };
  referral_binding: {
    bound: boolean;
    inviter_address: string | null;
  };
};

export type ReferralProfileResponse = {
  wallet_address: string;
  referral_code: string;
  referral_url: string;
  qr_payload: string;
  inviter_address: string | null;
  total_invitees: number;
  advocate_eligible: boolean;
  advocate_airdropped: boolean;
};

export type ReferralInviteesResponse = {
  items: Array<{
    invitee_address: string;
    bound_at: string;
  }>;
  total: number;
};

export type MintAuthorizationResponse = {
  wallet_address: string;
  nonce: string;
  deadline: number;
  signature: string;
  contract_address: string;
};

export type PioneerStatusResponse = {
  contract_address: string;
  total_minted: string;
  mint_start_time: string;
  mint_end_time: string;
  mint_closed: boolean;
  paused: boolean;
  has_claimed: boolean;
  collection_name: string;
  collection_symbol: string;
  stale?: boolean;
};

function formatApiErrorMessage(text: string, status: number) {
  if (!text) {
    return `Request failed with status ${status}`;
  }

  try {
    const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
    const message = typeof parsed.message === "string" ? parsed.message : parsed.error;
    if (typeof message === "string") {
      return message.replace(/_/g, " ");
    }
  } catch {
    return text;
  }

  return text;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  let lastNetworkError: unknown = null;

  for (let attempt = 0; attempt <= API_RETRY_DELAYS_MS.length; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    let response: Response;

    try {
      const headers = {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {})
      };

      response = await fetch(`${appConfig.apiBaseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers
      });
    } catch (error) {
      lastNetworkError = error;
      window.clearTimeout(timeoutId);
      if (attempt < API_RETRY_DELAYS_MS.length) {
        await sleep(API_RETRY_DELAYS_MS[attempt]);
        continue;
      }

      if (error instanceof DOMException && error.name === "AbortError") {
        throw new Error(`Backend API timed out at ${appConfig.apiBaseUrl}.`);
      }

      throw new Error(`Backend API is unreachable at ${appConfig.apiBaseUrl}.`);
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const text = await response.text();
      throw new Error(formatApiErrorMessage(text, response.status));
    }

    return response.json() as Promise<T>;
  }

  throw lastNetworkError instanceof Error ? lastNetworkError : new Error(`Backend API is unreachable at ${appConfig.apiBaseUrl}.`);
}

export function createLoginNonce(walletAddress: string) {
  return requestJson<NonceResponse>("/auth/nonce", {
    method: "POST",
    body: JSON.stringify({ wallet_address: walletAddress })
  });
}

export function verifyLogin(walletAddress: string, nonce: string, signature: string, referralCode?: string | null) {
  return requestJson<VerifyResponse>("/auth/verify", {
    method: "POST",
    body: JSON.stringify({
      wallet_address: walletAddress,
      nonce,
      signature,
      referral_code: referralCode || undefined
    })
  });
}

export function createPioneerMintAuthorization(accessToken: string) {
  return requestJson<MintAuthorizationResponse>("/badges/pioneer/mint-authorization", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({})
  });
}

export function getPioneerStatus(accessToken?: string | null) {
  return requestJson<PioneerStatusResponse>("/badges/pioneer/status", {
    headers: accessToken
      ? {
          Authorization: `Bearer ${accessToken}`
        }
      : undefined
  });
}

export function createPioneerMintRecord(accessToken: string, txHash: string, tokenId?: string | null) {
  return requestJson<{ id: string }>("/badges/pioneer/mint-records", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({
      tx_hash: txHash,
      token_id: tokenId || undefined
    })
  });
}

export function getReferralProfile(accessToken: string) {
  return requestJson<ReferralProfileResponse>("/me/referral", {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });
}

export function getReferralInvitees(accessToken: string) {
  return requestJson<ReferralInviteesResponse>("/me/referral/invitees", {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });
}
