export const pioneerBadgeAbi = [
  "function mint(uint256 nonce, uint256 deadline, bytes signature) external returns (uint256 tokenId)",
  "function totalMinted() external view returns (uint256)",
  "function mintStartTime() external view returns (uint256)",
  "function mintEndTime() external view returns (uint256)",
  "function mintClosed() external view returns (bool)",
  "function paused() external view returns (bool)",
  "function hasClaimed(address wallet) external view returns (bool)",
  "function name() external view returns (string)",
  "function symbol() external view returns (string)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"
] as const;
