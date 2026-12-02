import { Bookmark, Check, Minus, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { keccak256, type Address, type Hex } from 'viem';
import { BatchSaltPanel } from './components/BatchSaltPanel';
import { CodeExportPanel } from './components/CodeExportPanel';
import { CopyButton } from './components/CopyButton';
import { Create2MinerPanel } from './components/Create2MinerPanel';
import { SaltByteInspector } from './components/SaltByteInspector';
import {
  buildEip1167InitCode,
  CANONICAL_FACTORIES,
  computeCreate2,
  DEFAULT_DEPLOYER_ADDRESS,
  DEFAULT_TARGET_ADDRESS,
  deriveAddressSalts,
  EMPTY_BYTECODE_HASH,
  generateRandomBytesHex,
  isValidBytes32Hex,
  isValidHexPayload,
  validateEvmAddress,
} from './lib/saltCrypto';

type WorkspaceTab = 'generator' | 'miner' | 'batch' | 'code';

interface PinnedSaltRecord {
  id: string;
  targetAddress: Address;
  label: string;
  salt: Hex;
  predictedAddress: Address | null;
  createdAt: string;
}

const STORAGE_KEY = 'saltforge_pinned_salts_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('generator');

  // Primary deployer & target address inputs preloaded with user's requested addresses
  const [deployerInput, setDeployerInput] = useState<string>(DEFAULT_DEPLOYER_ADDRESS);
  const [addressInput, setAddressInput] = useState<string>(DEFAULT_TARGET_ADDRESS);
  const [domainLabel, setDomainLabel] = useState<string>('vault-v1');
  const [nonce, setNonce] = useState<number>(0);
  const [crossChainProtected, setCrossChainProtected] = useState<boolean>(true);
  const [entropy11, setEntropy11] = useState<Hex>(() => generateRandomBytesHex(11));
  const [entropy32, setEntropy32] = useState<Hex>(() => generateRandomBytesHex(32));
  const [selectedSaltId, setSelectedSaltId] = useState<string>('deployer-target-paired');

  // Shared CREATE2 context state across Inspector, Miner, Batch, and Code Export
  const [deployerId, setDeployerId] = useState<string>('default-deployer');
  const [customDeployer, setCustomDeployer] = useState<string>(DEFAULT_DEPLOYER_ADDRESS);
  const [initCodeMode, setInitCodeMode] = useState<'empty' | 'eip1167' | 'raw' | 'hash'>('empty');
  const [rawInitCode, setRawInitCode] = useState<string>('0x');
  const [customInitCodeHash, setCustomInitCodeHash] = useState<string>(EMPTY_BYTECODE_HASH);

  // Pinned salts persisted in localStorage
  const [pinnedSalts, setPinnedSalts] = useState<PinnedSaltRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as PinnedSaltRecord[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedSalts));
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedSalts]);

  const deployerValidation = useMemo(() => validateEvmAddress(deployerInput), [deployerInput]);
  const validDeployer: Address = (deployerValidation.checksummed ??
    DEFAULT_DEPLOYER_ADDRESS) as Address;

  const addressValidation = useMemo(() => validateEvmAddress(addressInput), [addressInput]);
  const validAddress: Address = (addressValidation.checksummed ??
    DEFAULT_TARGET_ADDRESS) as Address;

  const derivedSalts = useMemo(
    () =>
      deriveAddressSalts(validAddress, {
        deployerAddress: validDeployer,
        label: domainLabel,
        nonce,
        crossChainProtected,
        entropy11,
        entropy32,
      }),
    [validDeployer, validAddress, domainLabel, nonce, crossChainProtected, entropy11, entropy32]
  );

  const selectedSalt = useMemo(
    () => derivedSalts.find((s) => s.id === selectedSaltId) ?? derivedSalts[0],
    [derivedSalts, selectedSaltId]
  );

  const resolvedDeployer = useMemo<Address>(() => {
    if (deployerId === 'default-deployer') return validDeployer;
    if (deployerId === 'active') return validAddress;
    if (deployerId === 'custom') {
      const check = validateEvmAddress(customDeployer);
      return (check.checksummed ?? validDeployer) as Address;
    }
    return CANONICAL_FACTORIES.find((f) => f.id === deployerId)?.address ?? validDeployer;
  }, [deployerId, customDeployer, validDeployer, validAddress]);

  const resolvedInitCodeHash = useMemo<Hex>(() => {
    if (initCodeMode === 'empty') return EMPTY_BYTECODE_HASH;
    if (initCodeMode === 'eip1167') return keccak256(buildEip1167InitCode(validAddress));
    if (initCodeMode === 'raw' && isValidHexPayload(rawInitCode)) {
      return keccak256(rawInitCode.trim() as Hex);
    }
    if (initCodeMode === 'hash' && isValidBytes32Hex(customInitCodeHash)) {
      return customInitCodeHash.trim() as Hex;
    }
    return EMPTY_BYTECODE_HASH;
  }, [initCodeMode, rawInitCode, customInitCodeHash, validAddress]);

  const predictedCreate2Address = useMemo(
    () => computeCreate2(resolvedDeployer, selectedSalt.salt, resolvedInitCodeHash),
    [resolvedDeployer, selectedSalt.salt, resolvedInitCodeHash]
  );

  const handleRegenerateEntropy = () => {
    setEntropy11(generateRandomBytesHex(11));
    setEntropy32(generateRandomBytesHex(32));
  };

  const handlePinSalt = (label: string, salt: Hex, predicted: Address | null) => {
    const exists = pinnedSalts.some((item) => item.salt.toLowerCase() === salt.toLowerCase());
    if (exists) return;

    const entry: PinnedSaltRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      targetAddress: validAddress,
      label,
      salt,
      predictedAddress: predicted,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setPinnedSalts((prev) => [entry, ...prev]);
  };

  const handleRemovePinned = (id: string) => {
    setPinnedSalts((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('generator');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SaltForge
          </a>

          <nav aria-label="Primary sections" className="hidden md:flex items-center gap-6">
            {(
              [
                { id: 'generator', label: 'Salt Generator' },
                { id: 'miner', label: 'CREATE2 Miner' },
                { id: 'batch', label: 'Batch Salts' },
                { id: 'code', label: 'Code Export' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer ${
                  activeTab === item.id
                    ? 'text-slate-900 border-blue-600'
                    : 'text-slate-500 border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleRegenerateEntropy}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Random Salt</span>
            </button>
          </div>
        </div>

        {/* Mobile sub-nav */}
        <div className="md:hidden border-t border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto bg-white">
          {(
            [
              { id: 'generator', label: 'Salt Generator' },
              { id: 'miner', label: 'CREATE2 Miner' },
              { id: 'batch', label: 'Batch Salts' },
              { id: 'code', label: 'Code Export' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Page Heading + Target Address Input Bar */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                EVM Address Salt &amp; CREATE2 Workbench
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Derive permissioned CreateX salts, Keccak-256 hashes, and deterministic CREATE2 deployment parameters for any Ethereum address.
              </p>
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-2 whitespace-nowrap">
              <span>256-bit (bytes32)</span>
              <span aria-hidden="true">·</span>
              <span>EIP-55 &amp; EIP-1014 Verified</span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Deployer Address Input */}
            <div>
              <label htmlFor="deployer-evm-address" className="block text-xs font-medium text-slate-700 mb-1.5">
                Deployer Address (Factory / Sender)
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  id="deployer-evm-address"
                  type="text"
                  value={deployerInput}
                  onChange={(e) => setDeployerInput(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="0x..."
                  className={`flex-1 h-10 px-3 font-mono text-xs sm:text-sm rounded-md border bg-white text-slate-900 focus:outline-none focus:ring-2 ${
                    deployerValidation.isValidFormat
                      ? 'border-slate-200 focus:ring-blue-600 focus:border-blue-600'
                      : 'border-red-300 focus:ring-red-600 focus:border-red-600'
                  }`}
                />
                <div className="flex items-center gap-2 shrink-0">
                  {deployerInput.trim() !== DEFAULT_DEPLOYER_ADDRESS && (
                    <button
                      type="button"
                      onClick={() => setDeployerInput(DEFAULT_DEPLOYER_ADDRESS)}
                      className="inline-flex items-center gap-1.5 px-2.5 h-10 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  )}
                  <CopyButton value={validDeployer} label="Copy" size="sm" className="h-10 px-3" />
                </div>
              </div>
              <div className="mt-1.5 text-xs">
                {deployerValidation.isValidFormat ? (
                  <span className={deployerValidation.isValidChecksum ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    {deployerValidation.isValidChecksum ? 'Valid EIP-55 Checksum' : 'Valid Hex Address'}
                  </span>
                ) : (
                  <span role="alert" className="text-red-700 font-medium">
                    {deployerValidation.error}
                  </span>
                )}
              </div>
            </div>

            {/* Target Address Input */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="target-evm-address" className="block text-xs font-medium text-slate-700">
                  Target Contract / Account Address
                </label>
                <button
                  type="button"
                  onClick={() => setActiveTab('miner')}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open CREATE2 Target Miner →
                </button>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  id="target-evm-address"
                  type="text"
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="0x..."
                  className={`flex-1 h-10 px-3 font-mono text-xs sm:text-sm rounded-md border bg-white text-slate-900 focus:outline-none focus:ring-2 ${
                    addressValidation.isValidFormat
                      ? 'border-slate-200 focus:ring-blue-600 focus:border-blue-600'
                      : 'border-red-300 focus:ring-red-600 focus:border-red-600'
                  }`}
                />
                <div className="flex items-center gap-2 shrink-0">
                  {addressValidation.isValidFormat && !addressValidation.isValidChecksum && addressValidation.checksummed && (
                    <button
                      type="button"
                      onClick={() => setAddressInput(addressValidation.checksummed!)}
                      className="px-2.5 h-10 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Checksum
                    </button>
                  )}
                  {addressInput.trim() !== DEFAULT_TARGET_ADDRESS && (
                    <button
                      type="button"
                      onClick={() => setAddressInput(DEFAULT_TARGET_ADDRESS)}
                      className="inline-flex items-center gap-1.5 px-2.5 h-10 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  )}
                  <CopyButton value={validAddress} label="Copy" size="sm" className="h-10 px-3" />
                </div>
              </div>
              <div className="mt-1.5 text-xs">
                {addressValidation.isValidFormat ? (
                  <span className={addressValidation.isValidChecksum ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    {addressValidation.isValidChecksum ? 'Valid EIP-55 Checksum' : 'Valid Hex Address (Non-checksummed)'}
                  </span>
                ) : (
                  <span role="alert" className="text-red-700 font-medium">
                    {addressValidation.error}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Workspace Tab Content */}
        {activeTab === 'generator' && (
          <div className="space-y-6">
            {/* Derivation Controls & Generated Salts Table */}
            <section className="bg-white border border-slate-200 rounded-lg">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Derived bytes32 Salts
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select any row to inspect its 32-byte structure and predicted CREATE2 deployment address.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="domain-label" className="text-xs text-slate-600 whitespace-nowrap">
                      Label
                    </label>
                    <input
                      id="domain-label"
                      type="text"
                      value={domainLabel}
                      onChange={(e) => setDomainLabel(e.target.value)}
                      className="w-28 h-8 px-2.5 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-600 mr-1">Nonce</span>
                    <button
                      type="button"
                      onClick={() => setNonce((n) => Math.max(0, n - 1))}
                      aria-label="Decrement nonce"
                      className="w-8 h-8 inline-flex items-center justify-center border border-slate-200 rounded-md bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      aria-label="Deployment nonce"
                      value={nonce}
                      onChange={(e) => setNonce(Math.max(0, Number(e.target.value) || 0))}
                      className="w-14 h-8 px-2 text-center text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-white text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setNonce((n) => n + 1)}
                      aria-label="Increment nonce"
                      className="w-8 h-8 inline-flex items-center justify-center border border-slate-200 rounded-md bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pl-1">
                    <input
                      type="checkbox"
                      checked={crossChainProtected}
                      onChange={(e) => setCrossChainProtected(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span className="whitespace-nowrap">Cross-Chain Guard (0x01)</span>
                  </label>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {derivedSalts.map((item) => {
                  const isSelected = item.id === selectedSalt.id;
                  const isPinned = pinnedSalts.some(
                    (p) => p.salt.toLowerCase() === item.salt.toLowerCase()
                  );
                  const rowPredicted = computeCreate2(
                    resolvedDeployer,
                    item.salt,
                    resolvedInitCodeHash
                  );

                  return (
                    <div
                      key={item.id}
                      className={`px-5 py-4 transition-colors ${
                        isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedSaltId(item.id)}
                              className="text-sm font-semibold text-slate-900 hover:text-blue-700 text-left cursor-pointer focus-visible:outline-none focus-visible:underline"
                            >
                              {item.name}
                            </button>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-xs font-mono text-slate-500">
                              {item.formula}
                            </span>
                          </div>

                          <div
                            onClick={() => setSelectedSaltId(item.id)}
                            className="font-mono text-xs sm:text-sm text-slate-900 break-all cursor-pointer select-all pt-0.5"
                          >
                            {item.salt}
                          </div>

                          <p className="text-xs text-slate-500">
                            {item.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedSaltId(item.id)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {isSelected ? 'Inspecting' : 'Inspect'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handlePinSalt(item.name, item.salt, rowPredicted)}
                            disabled={isPinned}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isPinned ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                <span>Pinned</span>
                              </>
                            ) : (
                              <>
                                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Pin</span>
                              </>
                            )}
                          </button>

                          <CopyButton value={item.salt} label="Copy" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 32-Byte Structural Inspector for Active Salt */}
            <SaltByteInspector
              selectedSalt={selectedSalt}
              predictedCreate2Address={predictedCreate2Address}
              deployerAddress={resolvedDeployer}
            />
          </div>
        )}

        {activeTab === 'miner' && (
          <Create2MinerPanel
            targetAddress={validAddress}
            configuredDeployerAddress={validDeployer}
            activeSalt={selectedSalt.salt}
            crossChainProtected={crossChainProtected}
            deployerId={deployerId}
            customDeployer={customDeployer}
            initCodeMode={initCodeMode}
            rawInitCode={rawInitCode}
            customInitCodeHash={customInitCodeHash}
            onDeployerIdChange={setDeployerId}
            onCustomDeployerChange={setCustomDeployer}
            onInitCodeModeChange={setInitCodeMode}
            onRawInitCodeChange={setRawInitCode}
            onCustomInitCodeHashChange={setCustomInitCodeHash}
            onApplyMinedSalt={(salt, addr) =>
              handlePinSalt('Vanity Mined Salt', salt, addr)
            }
          />
        )}

        {activeTab === 'batch' && (
          <BatchSaltPanel
            targetAddress={validAddress}
            deployerAddress={resolvedDeployer}
            initCodeHash={resolvedInitCodeHash}
            label={domainLabel}
            crossChainProtected={crossChainProtected}
          />
        )}

        {activeTab === 'code' && (
          <CodeExportPanel
            targetAddress={validAddress}
            selectedSalt={selectedSalt.salt}
            deployerAddress={resolvedDeployer}
            initCodeHash={resolvedInitCodeHash}
            predictedAddress={predictedCreate2Address}
          />
        )}

        {/* Pinned Salts Ledger (Persistent via localStorage) */}
        <section className="bg-white border border-slate-200 rounded-lg">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Pinned Salts Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Saved locally in your browser for deployment verification.
              </p>
            </div>
            {pinnedSalts.length > 0 && (
              <button
                type="button"
                onClick={() => setPinnedSalts([])}
                className="text-xs font-medium text-slate-500 hover:text-red-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear Ledger
              </button>
            )}
          </div>

          {pinnedSalts.length === 0 ? (
            <div className="px-5 py-6 text-xs text-slate-500 text-center">
              No pinned salts yet. Click Pin on any generated or mined salt to store it here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                    <th className="py-2 px-4">Origin</th>
                    <th className="py-2 px-4">Target Address</th>
                    <th className="py-2 px-4">bytes32 Salt</th>
                    <th className="py-2 px-4">Predicted CREATE2</th>
                    <th className="py-2 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {pinnedSalts.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                        {entry.label}
                        <span className="text-slate-400 font-normal ml-2 tabular-nums">
                          {entry.createdAt}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {entry.targetAddress.slice(0, 8)}...{entry.targetAddress.slice(-6)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-900 break-all">
                        {entry.salt}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {entry.predictedAddress
                          ? `${entry.predictedAddress.slice(0, 10)}...${entry.predictedAddress.slice(-6)}`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <CopyButton value={entry.salt} label="Copy" />
                          <button
                            type="button"
                            onClick={() => handleRemovePinned(entry.id)}
                            aria-label="Remove pinned salt"
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>SaltForge · Client-side Keccak-256 &amp; EIP-1014 CREATE2 Workbench</span>
          <span>All cryptographic derivations execute locally in your browser.</span>
        </div>
      </footer>
    </div>
  );
}
