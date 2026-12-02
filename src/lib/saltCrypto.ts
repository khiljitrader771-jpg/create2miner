import {
  encodePacked,
  getAddress,
  getContractAddress,
  isAddress,
  isHex,
  keccak256,
  pad,
  type Address,
  type Hex,
} from 'viem';

export const DEFAULT_DEPLOYER_ADDRESS = '0xDdbbDA6b76A27Cf22950Dac71B4251f84f85D5be';
export const DEFAULT_TARGET_ADDRESS = '0xd9145CCE52D386f254917e481eB44e9943F39138';

export const EMPTY_BYTECODE_HASH: Hex = keccak256('0x');

export interface CanonicalFactory {
  id: string;
  name: string;
  address: Address;
  note: string;
}

export const CANONICAL_FACTORIES: CanonicalFactory[] = [
  {
    id: 'default-deployer',
    name: 'Configured Deployer Address',
    address: DEFAULT_DEPLOYER_ADDRESS as Address,
    note: 'Primary deployer / factory address',
  },
  {
    id: 'active',
    name: 'Target Address (Self-Deployer)',
    address: DEFAULT_TARGET_ADDRESS as Address,
    note: 'Use the target address itself as msg.sender / deployer',
  },
  {
    id: 'createx',
    name: 'CreateX Universal Factory',
    address: '0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed',
    note: 'Canonical cross-chain permissioned CREATE2/CREATE3 deployer',
  },
  {
    id: 'arachnid',
    name: 'Arachnid Deterministic Proxy',
    address: '0x4e59b44847b379578588920cA78FbF26c0B4956C',
    note: 'Standard Foundry / Forge deterministic deployment proxy',
  },
  {
    id: 'safe',
    name: 'Safe Singleton Factory',
    address: '0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7',
    note: 'EIP-2470 deterministic factory used across EVM networks',
  },
];

export interface AddressValidation {
  raw: string;
  isValidFormat: boolean;
  isValidChecksum: boolean;
  checksummed: Address | null;
  normalizedLower: string | null;
  error: string | null;
}

export function validateEvmAddress(input: string): AddressValidation {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      raw: input,
      isValidFormat: false,
      isValidChecksum: false,
      checksummed: null,
      normalizedLower: null,
      error: 'Enter a 20-byte EVM hex address (0x followed by 40 hex characters).',
    };
  }

  if (!isAddress(trimmed, { strict: false })) {
    return {
      raw: input,
      isValidFormat: false,
      isValidChecksum: false,
      checksummed: null,
      normalizedLower: null,
      error: 'Invalid EVM address format. Expected 0x followed by 40 hexadecimal characters.',
    };
  }

  const checksummed = getAddress(trimmed);
  const isValidChecksum = trimmed === checksummed;

  return {
    raw: input,
    isValidFormat: true,
    isValidChecksum,
    checksummed,
    normalizedLower: checksummed.toLowerCase(),
    error: null,
  };
}

export function generateRandomBytesHex(byteLength: number): Hex {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '0x';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex as Hex;
}

export interface SaltDerivationOptions {
  deployerAddress?: Address;
  label: string;
  nonce: number;
  crossChainProtected: boolean;
  entropy11: Hex; // 11 bytes (22 hex chars + 0x)
  entropy32: Hex; // 32 bytes (64 hex chars + 0x)
}

export interface GeneratedSaltItem {
  id: string;
  name: string;
  formula: string;
  description: string;
  salt: Hex;
  category: 'permissioned' | 'deterministic' | 'random' | 'padded';
  segments?: {
    label: string;
    hex: string;
    bytes: string;
    tone: 'address' | 'flag' | 'entropy';
  }[];
}

export function deriveAddressSalts(
  address: Address,
  options: SaltDerivationOptions
): GeneratedSaltItem[] {
  const addrLowerNoPrefix = address.slice(2).toLowerCase();
  const flagByte = options.crossChainProtected ? '01' : '00';
  const cleanEntropy11 = options.entropy11.startsWith('0x')
    ? options.entropy11.slice(2).padEnd(22, '0').slice(0, 22)
    : options.entropy11.padEnd(22, '0').slice(0, 22);

  // 1. CreateX Permissioned Salt: [20B address][1B flag][11B entropy]
  const createXSalt = `0x${addrLowerNoPrefix}${flagByte}${cleanEntropy11}` as Hex;

  // 2. Keccak256 of packed address
  const keccakAddressSalt = keccak256(encodePacked(['address'], [address]));

  // 3. Deterministic Domain + Nonce Salt: keccak256(abi.encodePacked(address, label, uint256(nonce)))
  const safeNonce = Number.isFinite(options.nonce) && options.nonce >= 0 ? Math.floor(options.nonce) : 0;
  const domainNonceSalt = keccak256(
    encodePacked(['address', 'string', 'uint256'], [address, options.label, BigInt(safeNonce)])
  );

  // 4. CSPRNG Address-Bound Salt: keccak256(abi.encodePacked(address, random32))
  const csprngBoundSalt = keccak256(
    encodePacked(['address', 'bytes32'], [address, options.entropy32])
  );

  // 5. Left-Padded bytes32 (uint256(uint160(addr)))
  const leftPaddedSalt = pad(address.toLowerCase() as Hex, { size: 32, dir: 'left' });

  // 6. Right-Padded bytes32 (bytes20(addr))
  const rightPaddedSalt = pad(address.toLowerCase() as Hex, { size: 32, dir: 'right' });

  // 7. Deployer + Target Paired Salt (if deployer provided)
  const deployer = options.deployerAddress ?? (DEFAULT_DEPLOYER_ADDRESS as Address);
  const deployerTargetSalt = keccak256(
    encodePacked(['address', 'address', 'uint256'], [deployer, address, BigInt(safeNonce)])
  );

  return [
    {
      id: 'deployer-target-paired',
      name: 'Deployer & Target Paired Salt',
      formula: `keccak256(abi.encodePacked(deployer, target, uint256(${safeNonce})))`,
      description:
        'Deterministic bytes32 salt cryptographically binding the deployer address, target address, and deployment nonce.',
      salt: deployerTargetSalt,
      category: 'deterministic',
    },
    {
      id: 'createx-permissioned',
      name: 'CreateX Permissioned Salt',
      formula: 'abi.encodePacked(address, guardFlag, entropy11)',
      description:
        'Embeds the 20-byte address in bytes 0..19 to prevent deployment front-running in CreateX and guarded factories.',
      salt: createXSalt,
      category: 'permissioned',
      segments: [
        {
          label: 'Sender Guard',
          hex: addrLowerNoPrefix,
          bytes: 'Bytes 0..19 (20 B)',
          tone: 'address',
        },
        {
          label: options.crossChainProtected ? 'Cross-Chain Lock (0x01)' : 'Multi-Chain Open (0x00)',
          hex: flagByte,
          bytes: 'Byte 20 (1 B)',
          tone: 'flag',
        },
        {
          label: 'Random Entropy',
          hex: cleanEntropy11,
          bytes: 'Bytes 21..31 (11 B)',
          tone: 'entropy',
        },
      ],
    },
    {
      id: 'domain-nonce',
      name: 'Deterministic Domain & Nonce Salt',
      formula: `keccak256(abi.encodePacked(address, "${options.label}", uint256(${safeNonce})))`,
      description:
        'Reproducible bytes32 salt bound to this address, your domain label, and an incrementing deployment nonce.',
      salt: domainNonceSalt,
      category: 'deterministic',
    },
    {
      id: 'keccak-address',
      name: 'Keccak-256 Address Hash',
      formula: 'keccak256(abi.encodePacked(address))',
      description:
        'Canonical 256-bit Keccak digest of the raw 20-byte EVM address.',
      salt: keccakAddressSalt,
      category: 'deterministic',
    },
    {
      id: 'csprng-bound',
      name: 'CSPRNG Address-Bound Salt',
      formula: 'keccak256(abi.encodePacked(address, entropy32))',
      description:
        'High-entropy 256-bit salt derived from Web Crypto CSPRNG mixed with the target address.',
      salt: csprngBoundSalt,
      category: 'random',
    },
    {
      id: 'left-padded',
      name: 'Left-Padded bytes32 (uint160)',
      formula: 'bytes32(uint256(uint160(address)))',
      description:
        'Zero-extended 32-byte word aligning the 20-byte address to the lower 160 bits.',
      salt: leftPaddedSalt,
      category: 'padded',
    },
    {
      id: 'right-padded',
      name: 'Right-Padded bytes32 (bytes20)',
      formula: 'bytes32(bytes20(address))',
      description:
        'Left-aligned 32-byte word placing the 20-byte address in the upper 160 bits.',
      salt: rightPaddedSalt,
      category: 'padded',
    },
  ];
}

export function buildEip1167InitCode(implementation: Address): Hex {
  const implNoPrefix = implementation.slice(2).toLowerCase();
  return `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${implNoPrefix}5af43d82803e903d91602b57fd5bf3` as Hex;
}

export function isValidBytes32Hex(value: string): boolean {
  const trimmed = value.trim();
  return /^0x[0-9a-fA-F]{64}$/.test(trimmed);
}

export function isValidHexPayload(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '0x') return true;
  return isHex(trimmed) && trimmed.length % 2 === 0;
}

export function computeCreate2(
  deployer: Address,
  salt: Hex,
  initCodeHash: Hex
): Address | null {
  try {
    if (!isValidBytes32Hex(salt) || !isValidBytes32Hex(initCodeHash)) {
      return null;
    }
    return getContractAddress({
      opcode: 'CREATE2',
      from: deployer,
      salt,
      bytecodeHash: initCodeHash,
    });
  } catch {
    return null;
  }
}

export interface CanonicalCheckResult {
  matchedCreate2Salt: Hex | null;
  matchedCreate2Label: string | null;
  matchedCreateNonce: number | null;
  checkedCount: number;
}

export function checkCanonicalSaltsForTarget(
  deployer: Address,
  target: Address,
  initCodeHash: Hex
): CanonicalCheckResult {
  const targetLower = target.toLowerCase();
  let checked = 0;

  const namedCandidates: { label: string; salt: Hex }[] = [
    { label: 'keccak256(target)', salt: keccak256(encodePacked(['address'], [target])) },
    { label: 'keccak256(deployer)', salt: keccak256(encodePacked(['address'], [deployer])) },
    { label: 'keccak256(deployer, target)', salt: keccak256(encodePacked(['address', 'address'], [deployer, target])) },
    { label: 'leftPad(target)', salt: pad(target.toLowerCase() as Hex, { size: 32, dir: 'left' }) },
    { label: 'leftPad(deployer)', salt: pad(deployer.toLowerCase() as Hex, { size: 32, dir: 'left' }) },
  ];

  for (const item of namedCandidates) {
    checked++;
    const addr = computeCreate2(deployer, item.salt, initCodeHash);
    if (addr && addr.toLowerCase() === targetLower) {
      return {
        matchedCreate2Salt: item.salt,
        matchedCreate2Label: item.label,
        matchedCreateNonce: null,
        checkedCount: checked,
      };
    }
  }

  // Check uint256 salts 0..255
  for (let i = 0; i <= 255; i++) {
    checked++;
    const salt = `0x${i.toString(16).padStart(64, '0')}` as Hex;
    const addr = computeCreate2(deployer, salt, initCodeHash);
    if (addr && addr.toLowerCase() === targetLower) {
      return {
        matchedCreate2Salt: salt,
        matchedCreate2Label: `uint256(${i})`,
        matchedCreateNonce: null,
        checkedCount: checked,
      };
    }
  }

  // Also check standard CREATE nonces 0..64 from deployer
  for (let nonce = 0; nonce <= 64; nonce++) {
    checked++;
    const addr = getContractAddress({
      opcode: 'CREATE',
      from: deployer,
      nonce: BigInt(nonce),
    });
    if (addr.toLowerCase() === targetLower) {
      return {
        matchedCreate2Salt: null,
        matchedCreate2Label: null,
        matchedCreateNonce: nonce,
        checkedCount: checked,
      };
    }
  }

  return {
    matchedCreate2Salt: null,
    matchedCreate2Label: null,
    matchedCreateNonce: null,
    checkedCount: checked,
  };
}
