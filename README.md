<p align="center">
  <img src="https://raw.githubusercontent.com/aitraceroot-labs/media-assets/main/assets/brand/aitraceroot-art-logo.png" alt="AiTraceRoot ART logo" width="220" />
</p>

# Pioneer Badge Mint

Single-page React + Vite app for the Pioneer Badge free mint flow.

## Flow

1. Connect wallet and switch to the configured BSC network.
2. Request `/auth/nonce`.
3. Sign the login message with the connected wallet.
4. Verify the signature through `/auth/verify`.
5. Request `/badges/pioneer/mint-authorization`.
6. Call `mint(uint256 nonce, uint256 deadline, bytes signature)` on the Pioneer Badge contract.

## Configuration

Production builds validate the required `VITE_*` values before Vite runs.

Required build-time environment variables:

- `VITE_API_BASE_URL`
- `VITE_CHAIN_ID`
- `VITE_CHAIN_NAME`
- `VITE_RPC_URL`
- `VITE_BLOCK_EXPLORER_URL`
- `VITE_PIONEER_CONTRACT_ADDRESS`
- `VITE_PIONEER_NFT_MEDIA_URL`

The default media URL points to a local development SVG. Production should use the finalized CDN or IPFS/Arweave gateway URL.

For RPC failover, set `VITE_RPC_URL` to a comma-separated list of HTTPS RPC endpoints.

The current frontend flow is intentionally two-step:

1. `Connect Wallet`: switch or update BSC Testnet, request wallet signature, and create the backend session.
2. `Mint Pioneer Badge`: request backend mint authorization, show `Confirm in Wallet` while the wallet transaction dialog is open, then show `Minting On-Chain` only after the transaction is broadcast.

Contract status is loaded from `/badges/pioneer/status` first. Browser-side RPC reads are only a fallback.

## Boundary

This repository contains the public mint interface only. It does not contain production environment files, private keys, backend services, admin panels, deployment scripts, source maps, or server configuration files.
