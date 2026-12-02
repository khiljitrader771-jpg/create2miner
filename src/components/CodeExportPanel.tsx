import { useState } from 'react';
import type { Address, Hex } from 'viem';
import { CopyButton } from './CopyButton';

interface CodeExportPanelProps {
  targetAddress: Address;
  selectedSalt: Hex;
  deployerAddress: Address;
  initCodeHash: Hex;
  predictedAddress: Address | null;
}

type SnippetTab = 'solidity-create2' | 'solidity-createx' | 'foundry' | 'viem';

export function CodeExportPanel({
  targetAddress,
  selectedSalt,
  deployerAddress,
  initCodeHash,
  predictedAddress,
}: CodeExportPanelProps) {
  const [tab, setTab] = useState<SnippetTab>('solidity-create2');

  const snippets: Record<SnippetTab, { title: string; subtitle: string; code: string }> = {
    'solidity-create2': {
      title: 'Solidity Native CREATE2 Deployment',
      subtitle: 'Uses the salted new operator introduced in Solidity ^0.8.0.',
      code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SaltedFactory {
    address public constant TARGET_ACCOUNT = ${targetAddress};
    bytes32 public constant SALT = ${selectedSalt};

    function deploy(bytes memory creationCode) external returns (address deployed) {
        bytes32 salt = SALT;
        assembly {
            deployed := create2(0, add(creationCode, 0x20), mload(creationCode), salt)
        }
        require(deployed != address(0), "CREATE2_FAILED");
    }

    function predictAddress(bytes32 initCodeHash) external view returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(
            bytes1(0xff),
            address(this),
            SALT,
            initCodeHash
        )))));
    }
}`,
    },
    'solidity-createx': {
      title: 'CreateX Permissioned Salt Deployment',
      subtitle: 'Front-running protected deployment where bytes 0..19 match msg.sender.',
      code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ICreateX {
    function deployCreate2(bytes32 salt, bytes memory initCode) external payable returns (address);
    function computeCreate2Address(bytes32 salt, bytes32 initCodeHash) external view returns (address);
}

contract CreateXDeployer {
    ICreateX public constant CREATEX = ICreateX(0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed);

    // Bytes 0..19: ${targetAddress.toLowerCase()}
    // Byte  20:    0x${selectedSalt.slice(42, 44)} (cross-chain guard flag)
    // Bytes 21..31: ${selectedSalt.slice(44)} (11-byte entropy)
    bytes32 public constant PERMISSIONED_SALT = ${selectedSalt};

    function deployWithGuard(bytes memory initCode) external returns (address) {
        // Must be called by ${targetAddress} when sender guard is active
        return CREATEX.deployCreate2(PERMISSIONED_SALT, initCode);
    }
}`,
    },
    foundry: {
      title: 'Foundry CLI (cast create2)',
      subtitle: 'Verify predicted deployment address directly in your terminal.',
      code: `cast create2 \\
  --deployer ${deployerAddress} \\
  --salt ${selectedSalt} \\
  --init-code-hash ${initCodeHash}

# Expected output: ${predictedAddress ?? 'N/A'}`,
    },
    viem: {
      title: 'TypeScript (viem)',
      subtitle: 'Deterministic CREATE2 computation using viem v2.',
      code: `import { getContractAddress } from 'viem';

const targetAddress = '${targetAddress}';
const deployerAddress = '${deployerAddress}';
const salt = '${selectedSalt}';
const bytecodeHash = '${initCodeHash}';

const predictedAddress = getContractAddress({
  opcode: 'CREATE2',
  from: deployerAddress,
  salt,
  bytecodeHash,
});

console.log('Predicted Address:', predictedAddress);
// ${predictedAddress ?? 'N/A'}`,
    },
  };

  const active = snippets[tab];

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Integration Snippets
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ready-to-paste Solidity, Foundry, and TypeScript code wired to your active salt.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              { id: 'solidity-create2', label: 'Solidity CREATE2' },
              { id: 'solidity-createx', label: 'CreateX Guard' },
              { id: 'foundry', label: 'Foundry cast' },
              { id: 'viem', label: 'TypeScript viem' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-medium text-slate-900">{active.title}</h3>
            <p className="text-xs text-slate-500">{active.subtitle}</p>
          </div>
          <CopyButton value={active.code} label="Copy Code" variant="primary" />
        </div>

        <pre className="bg-slate-900 text-slate-100 rounded-md p-4 text-xs font-mono leading-relaxed overflow-x-auto">
          <code>{active.code}</code>
        </pre>
      </div>
    </section>
  );
}
