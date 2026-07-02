const required = [
  "VITE_API_BASE_URL",
  "VITE_PUBLIC_APP_URL",
  "VITE_CHAIN_ID",
  "VITE_CHAIN_NAME",
  "VITE_RPC_URL",
  "VITE_BLOCK_EXPLORER_URL",
  "VITE_PIONEER_NFT_MEDIA_URL"
];

function isUrl(value) {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function isApiBaseUrl(value) {
  return value.startsWith("/") || isUrl(value);
}

function isAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function isPositiveInteger(value) {
  return /^\d+$/.test(value) && Number(value) > 0;
}

function fail(message) {
  console.error(`Build environment validation failed: ${message}`);
  process.exit(1);
}

for (const key of required) {
  if (!process.env[key]) {
    fail(`${key} is required for production builds.`);
  }
}

if (!isApiBaseUrl(process.env.VITE_API_BASE_URL)) {
  fail("VITE_API_BASE_URL must be an absolute URL or an app-relative path such as /api.");
}

if (!isUrl(process.env.VITE_PUBLIC_APP_URL)) {
  fail("VITE_PUBLIC_APP_URL must be an absolute URL.");
}

if (!isPositiveInteger(process.env.VITE_CHAIN_ID)) {
  fail("VITE_CHAIN_ID must be a positive integer.");
}

const rpcUrls = process.env.VITE_RPC_URL.split(",")
  .map((url) => url.trim())
  .filter(Boolean);

if (rpcUrls.length === 0 || rpcUrls.some((url) => !isUrl(url))) {
  fail("VITE_RPC_URL must contain one or more comma-separated absolute URLs.");
}

if (!isUrl(process.env.VITE_BLOCK_EXPLORER_URL)) {
  fail("VITE_BLOCK_EXPLORER_URL must be an absolute URL.");
}

if (process.env.VITE_PIONEER_CONTRACT_ADDRESS && !isAddress(process.env.VITE_PIONEER_CONTRACT_ADDRESS)) {
  fail("VITE_PIONEER_CONTRACT_ADDRESS must be a valid EVM address.");
}

if (!process.env.VITE_PIONEER_NFT_MEDIA_URL.startsWith("/") && !isUrl(process.env.VITE_PIONEER_NFT_MEDIA_URL)) {
  fail("VITE_PIONEER_NFT_MEDIA_URL must be an absolute URL or an app-relative path.");
}
