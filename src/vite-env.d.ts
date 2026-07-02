/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_PUBLIC_APP_URL?: string;
  readonly VITE_HOME_URL?: string;
  readonly VITE_DOCS_URL?: string;
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_CHAIN_NAME?: string;
  readonly VITE_RPC_URL?: string;
  readonly VITE_BLOCK_EXPLORER_URL?: string;
  readonly VITE_PIONEER_CONTRACT_ADDRESS?: string;
  readonly VITE_PIONEER_NFT_MEDIA_URL?: string;
  readonly VITE_PIONEER_SHOWCASE_MEDIA_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
