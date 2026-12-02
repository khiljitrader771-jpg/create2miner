import { Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getAddress, keccak256, type Address, type Hex } from 'viem';
import {
  buildEip1167InitCode,
  CANONICAL_FACTORIES,
  checkCanonicalSaltsForTarget,
  computeCreate2,
  EMPTY_BYTECODE_HASH,
  isValidBytes32Hex,
  isValidHexPayload,
  validateEvmAddress,
} from '../lib/saltCrypto';
import { CopyButton } from './CopyButton';

interface Create2MinerPanelProps {
  targetAddress: Address;
  configuredDeployerAddress: Address;
  activeSalt: Hex;
  crossChainProtected: boolean;
  deployerId: string;
  customDeployer: string;
  initCodeMode: 'empty' | 'eip1167' | 'raw' | 'hash';
  rawInitCode: string;
  customInitCodeHash: string;
  onDeployerIdChange: (id: string) => void;
  onCustomDeployerChange: (val: string) => void;
  onInitCodeModeChange: (mode: 'empty' | 'eip1167' | 'raw' | 'hash') => void;
  onRawInitCodeChange: (val: string) => void;
  onCustomInitCodeHashChange: (val: string) => void;
  onApplyMinedSalt: (salt: Hex, predictedAddress: Address) => void;
}

type SearchMode = 'target-match' | 'vanity';

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): Hex {
  let out = '0x';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out as Hex;
}

function countLeadingMatchingChars(a: string, b: string): number {
  let count = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] === b[i]) count++;
    else break;
  }
  return count;
}

export function Create2MinerPanel({
  targetAddress,
  configuredDeployerAddress,
  activeSalt,
  crossChainProtected,
  deployerId,
  customDeployer,
  initCodeMode,
  rawInitCode,
  customInitCodeHash,
  onDeployerIdChange,
  onCustomDeployerChange,
  onInitCodeModeChange,
  onRawInitCodeChange,
  onCustomInitCodeHashChange,
  onApplyMinedSalt,
}: Create2MinerPanelProps) {
  const [searchMode, setSearchMode] = useState<SearchMode>('target-match');
  const [targetPrefixLen, setTargetPrefixLen] = useState<number>(4);
  const [prefix, setPrefix] = useState('0000');
  const [suffix, setSuffix] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [preserveSenderGuard, setPreserveSenderGuard] = useState(false);

  const [isMining, setIsMining] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [hashRate, setHashRate] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [bestPartial, setBestPartial] = useState<{
    salt: Hex;
    address: Address;
    matchedChars: number;
  } | null>(null);
  const [minedResult, setMinedResult] = useState<{
    salt: Hex;
    address: Address;
    attempts: number;
    durationMs: number;
    matchedChars: number;
  } | null>(null);
  const [minerError, setMinerError] = useState<string | null>(null);

  const miningRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const resolvedDeployer = useMemo(() => {
    if (deployerId === 'default-deployer') return configuredDeployerAddress;
    if (deployerId === 'active') return targetAddress;
    if (deployerId === 'custom') {
      const check = validateEvmAddress(customDeployer);
      return check.checksummed;
    }
    const found = CANONICAL_FACTORIES.find((f) => f.id === deployerId);
    return found ? found.address : configuredDeployerAddress;
  }, [deployerId, customDeployer, targetAddress, configuredDeployerAddress]);

  const resolvedInitCodeHash = useMemo<Hex | null>(() => {
    if (initCodeMode === 'empty') return EMPTY_BYTECODE_HASH;
    if (initCodeMode === 'eip1167') {
      return keccak256(buildEip1167InitCode(targetAddress));
    }
    if (initCodeMode === 'raw') {
      if (!isValidHexPayload(rawInitCode)) return null;
      return keccak256(rawInitCode.trim() as Hex);
    }
    if (isValidBytes32Hex(customInitCodeHash)) {
      return customInitCodeHash.trim() as Hex;
    }
    return null;
  }, [initCodeMode, rawInitCode, customInitCodeHash, targetAddress]);

  const currentPredictedAddress = useMemo(() => {
    if (!resolvedDeployer || !resolvedInitCodeHash) return null;
    return computeCreate2(resolvedDeployer, activeSalt, resolvedInitCodeHash);
  }, [resolvedDeployer, activeSalt, resolvedInitCodeHash]);

  const canonicalCheck = useMemo(() => {
    if (!resolvedDeployer || !resolvedInitCodeHash) return null;
    return checkCanonicalSaltsForTarget(resolvedDeployer, targetAddress, resolvedInitCodeHash);
  }, [resolvedDeployer, targetAddress, resolvedInitCodeHash]);

  const cleanPrefix =
    searchMode === 'target-match'
      ? targetAddress.slice(2, 2 + targetPrefixLen)
      : prefix.trim().replace(/^0x/i, '');
  const cleanSuffix = searchMode === 'target-match' ? '' : suffix.trim();

  const isPatternValid =
    /^[0-9a-fA-F]*$/.test(cleanPrefix) &&
    /^[0-9a-fA-F]*$/.test(cleanSuffix) &&
    cleanPrefix.length + cleanSuffix.length > 0 &&
    cleanPrefix.length + cleanSuffix.length <= 40;

  const expectedDifficulty = useMemo(() => {
    const len = cleanPrefix.length + cleanSuffix.length;
    if (len === 0 || !isPatternValid) return null;
    return Math.pow(16, len);
  }, [cleanPrefix, cleanSuffix, isPatternValid]);

  const stopMining = () => {
    miningRef.current = false;
    setIsMining(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      miningRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const startMining = () => {
    setMinerError(null);
    if (!resolvedDeployer) {
      setMinerError('Provide a valid deployer address before mining.');
      return;
    }
    if (!resolvedInitCodeHash) {
      setMinerError('Provide valid initCode hex or a 32-byte initCodeHash.');
      return;
    }
    if (!isPatternValid) {
      setMinerError('Enter a valid hexadecimal prefix and/or suffix (1–40 hex characters).');
      return;
    }

    const prefixLower = cleanPrefix.toLowerCase();
    const suffixLower = cleanSuffix.toLowerCase();
    const targetBodyLower = targetAddress.slice(2).toLowerCase();

    // 85-byte CREATE2 preimage: 0xff (1B) + deployer (20B) + salt (32B) + initCodeHash (32B)
    const buffer = new Uint8Array(85);
    buffer[0] = 0xff;
    buffer.set(hexToBytes(resolvedDeployer), 1);
    buffer.set(hexToBytes(resolvedInitCodeHash), 53);

    const saltSlice = buffer.subarray(21, 53);
    if (preserveSenderGuard) {
      saltSlice.set(hexToBytes(resolvedDeployer), 0);
      saltSlice[20] = crossChainProtected ? 0x01 : 0x00;
      const randTail = new Uint8Array(11);
      crypto.getRandomValues(randTail);
      saltSlice.set(randTail, 21);
    } else {
      crypto.getRandomValues(saltSlice);
    }

    const startTime = performance.now();
    let totalAttempts = 0;
    let counter = 0n;
    let bestLead = 0;

    miningRef.current = true;
    setIsMining(true);
    setAttempts(0);
    setHashRate(0);
    setElapsedMs(0);
    setBestPartial(null);
    setMinedResult(null);

    const mutateStartIdx = preserveSenderGuard ? 21 : 0;

    const runBatch = () => {
      if (!miningRef.current) return;

      const batchSize = 2500;
      for (let i = 0; i < batchSize; i++) {
        counter += 1n;
        let val = counter;
        for (let b = 31; b >= mutateStartIdx && b >= 24; b--) {
          saltSlice[b] = Number(val & 0xffn);
          val >>= 8n;
        }

        const hash = keccak256(buffer);
        const rawAddrHex = hash.slice(26);
        totalAttempts++;

        if (searchMode === 'target-match') {
          const lead = countLeadingMatchingChars(rawAddrHex, targetBodyLower);
          if (lead > bestLead) {
            bestLead = lead;
            setBestPartial({
              salt: bytesToHex(saltSlice),
              address: getAddress(`0x${rawAddrHex}`),
              matchedChars: lead,
            });
          }
        }

        if (
          (!prefixLower || rawAddrHex.startsWith(prefixLower)) &&
          (!suffixLower || rawAddrHex.endsWith(suffixLower))
        ) {
          const checksummed = getAddress(`0x${rawAddrHex}`);
          const addrBody = checksummed.slice(2);
          const checksumOk =
            !caseSensitive ||
            ((!cleanPrefix || addrBody.startsWith(cleanPrefix)) &&
              (!cleanSuffix || addrBody.endsWith(cleanSuffix)));

          if (checksumOk) {
            const finalSalt = bytesToHex(saltSlice);
            const duration = performance.now() - startTime;
            const matchedChars = countLeadingMatchingChars(rawAddrHex, targetBodyLower);
            miningRef.current = false;
            setIsMining(false);
            setAttempts(totalAttempts);
            setElapsedMs(duration);
            setHashRate(Math.round((totalAttempts / Math.max(duration, 1)) * 1000));
            setMinedResult({
              salt: finalSalt,
              address: checksummed,
              attempts: totalAttempts,
              durationMs: duration,
              matchedChars,
            });
            return;
          }
        }
      }

      const now = performance.now();
      const elapsed = now - startTime;
      setAttempts(totalAttempts);
      setElapsedMs(elapsed);
      setHashRate(Math.round((totalAttempts / Math.max(elapsed, 1)) * 1000));

      rafRef.current = requestAnimationFrame(runBatch);
    };

    rafRef.current = requestAnimationFrame(runBatch);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              CREATE2 Deterministic Address &amp; Target Salt Miner
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Computes EIP-1014 addresses via keccak256(0xff ++ deployer ++ salt ++ initCodeHash)[12:].
            </p>
          </div>
          {currentPredictedAddress && (
            <div className="text-right">
              <div className="text-xs text-slate-500">Current Active Salt Output</div>
              <div className="font-mono text-xs font-medium text-slate-900">
                {currentPredictedAddress}
              </div>
            </div>
          )}
        </div>

        {/* Instant Canonical Preimage Verification Banner */}
        {canonicalCheck && (
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            {canonicalCheck.matchedCreate2Salt ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-800">
                <div>
                  <span className="font-semibold">Exact CREATE2 Salt Found ({canonicalCheck.matchedCreate2Label}):</span>{' '}
                  <span className="font-mono">{canonicalCheck.matchedCreate2Salt}</span>
                </div>
                <CopyButton value={canonicalCheck.matchedCreate2Salt} label="Copy Salt" />
              </div>
            ) : canonicalCheck.matchedCreateNonce !== null ? (
              <div className="text-xs text-emerald-800">
                <span className="font-semibold">Standard CREATE Match:</span>{' '}
                {targetAddress} matches <span className="font-mono">CREATE(deployer, nonce={canonicalCheck.matchedCreateNonce})</span> (no salt used).
              </div>
            ) : (
              <div className="text-xs text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-800">Canonical Preimage Check ({canonicalCheck.checkedCount} checks):</span>{' '}
                None of salts <span className="font-mono">0..255</span>, Keccak address hashes, or CREATE nonces <span className="font-mono">0..64</span> from{' '}
                <span className="font-mono text-slate-800">{resolvedDeployer}</span> produce{' '}
                <span className="font-mono text-slate-800">{targetAddress}</span> for the selected initCodeHash.
                Finding an exact 40-hex-char (160-bit) CREATE2 preimage requires <span className="font-mono">2^160</span> (~1.46×10^48) Keccak hashes, which is cryptographically infeasible; use Target Prefix Mining below to match leading hex characters or supply the original contract initCodeHash.
              </div>
            )}
          </div>
        )}

        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left column: Deployer & InitCode */}
          <div className="space-y-4">
            <div>
              <label htmlFor="deployer-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                Deployer / Factory Contract
              </label>
              <select
                id="deployer-select"
                value={deployerId}
                onChange={(e) => onDeployerIdChange(e.target.value)}
                disabled={isMining}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-50"
              >
                {CANONICAL_FACTORIES.map((f) => {
                  const addr =
                    f.id === 'default-deployer'
                      ? configuredDeployerAddress
                      : f.id === 'active'
                        ? targetAddress
                        : f.address;
                  return (
                    <option key={f.id} value={f.id}>
                      {f.name} ({addr.slice(0, 10)}...)
                    </option>
                  );
                })}
                <option value="custom">Custom Deployer Address</option>
              </select>
              {deployerId === 'custom' && (
                <input
                  type="text"
                  value={customDeployer}
                  onChange={(e) => onCustomDeployerChange(e.target.value)}
                  disabled={isMining}
                  placeholder="0x..."
                  className="mt-2 w-full h-10 px-3 font-mono text-sm bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
              <p className="text-xs text-slate-500 mt-1.5 font-mono truncate">
                {resolvedDeployer ? `Deployer: ${resolvedDeployer}` : 'Invalid deployer address'}
              </p>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Contract InitCode Source
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'empty', label: 'Empty (0x)' },
                    { id: 'eip1167', label: 'EIP-1167 Proxy' },
                    { id: 'raw', label: 'InitCode Hex' },
                    { id: 'hash', label: 'InitCode Hash' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isMining}
                    onClick={() => onInitCodeModeChange(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      initCodeMode === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {initCodeMode === 'raw' && (
                <textarea
                  rows={3}
                  value={rawInitCode}
                  onChange={(e) => onRawInitCodeChange(e.target.value)}
                  disabled={isMining}
                  placeholder="0x6080604052..."
                  className="mt-2 w-full p-2.5 font-mono text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}

              {initCodeMode === 'hash' && (
                <input
                  type="text"
                  value={customInitCodeHash}
                  onChange={(e) => onCustomInitCodeHashChange(e.target.value)}
                  disabled={isMining}
                  placeholder="0x... (32-byte keccak256 of initCode)"
                  className="mt-2 w-full h-10 px-3 font-mono text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}

              <div className="mt-2 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                <div className="text-[11px] text-slate-500">Resolved keccak256(initCode)</div>
                <div className="font-mono text-xs text-slate-800 break-all mt-0.5">
                  {resolvedInitCodeHash ?? 'Invalid bytecode or bytes32 hash'}
                </div>
              </div>
            </div>
          </div>

          {/* Right column: Target Match & Vanity Miner Controls */}
          <div className="space-y-4">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Mining Objective
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  disabled={isMining}
                  onClick={() => setSearchMode('target-match')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    searchMode === 'target-match'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Match Target Address
                </button>
                <button
                  type="button"
                  disabled={isMining}
                  onClick={() => setSearchMode('vanity')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    searchMode === 'vanity'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Custom Prefix / Suffix
                </button>
              </div>
            </div>

            {searchMode === 'target-match' ? (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="target-depth" className="font-medium text-slate-700">
                      Target Prefix Depth ({targetPrefixLen} / 40 hex chars)
                    </label>
                    <span className="font-mono text-slate-500">
                      0x{targetAddress.slice(2, 2 + targetPrefixLen)}...
                    </span>
                  </div>
                  <input
                    id="target-depth"
                    type="range"
                    min={1}
                    max={8}
                    value={targetPrefixLen}
                    onChange={(e) => setTargetPrefixLen(Number(e.target.value))}
                    disabled={isMining}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-0.5">
                    <span>1 char (16)</span>
                    <span>4 chars (65k)</span>
                    <span>6 chars (16.7M)</span>
                    <span>8 chars (4.2B)</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vanity-prefix" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Address Prefix (after 0x)
                  </label>
                  <input
                    id="vanity-prefix"
                    type="text"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    disabled={isMining}
                    placeholder="0000"
                    maxLength={10}
                    className="w-full h-10 px-3 font-mono text-sm bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="vanity-suffix" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Address Suffix (optional)
                  </label>
                  <input
                    id="vanity-suffix"
                    type="text"
                    value={suffix}
                    onChange={(e) => setSuffix(e.target.value)}
                    disabled={isMining}
                    placeholder="cafe"
                    maxLength={10}
                    className="w-full h-10 px-3 font-mono text-sm bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={preserveSenderGuard}
                  onChange={(e) => setPreserveSenderGuard(e.target.checked)}
                  disabled={isMining}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  Preserve deployer <span className="font-mono">{(resolvedDeployer ?? configuredDeployerAddress).slice(0, 10)}...</span> in bytes 0..19 (CreateX guard)
                </span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                  disabled={isMining}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs text-slate-700">
                  Enforce case-sensitive EIP-55 checksum match
                </span>
              </label>
            </div>

            <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {expectedDifficulty !== null
                  ? `Est. avg hashes: ${expectedDifficulty.toLocaleString()}`
                  : 'Enter hex characters to estimate'}
              </div>
              <div className="flex items-center gap-2">
                {(minedResult || bestPartial) && !isMining && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinedResult(null);
                      setBestPartial(null);
                      setAttempts(0);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
                {isMining ? (
                  <button
                    type="button"
                    onClick={stopMining}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pause className="w-4 h-4" aria-hidden="true" />
                    <span>Stop Mining</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startMining}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{searchMode === 'target-match' ? 'Mine Closest Salt' : 'Mine Vanity Salt'}</span>
                  </button>
                )}
              </div>
            </div>

            {minerError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {minerError}
              </div>
            )}
          </div>
        </div>

        {/* Live Mining Telemetry & Result Bar */}
        {(isMining || attempts > 0 || minedResult || bestPartial) && (
          <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 space-y-4">
            <div className="grid grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Status</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {isMining ? 'Mining in progress' : minedResult ? 'Match found' : 'Paused'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Salts Tested</div>
                <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                  {attempts.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Throughput · Elapsed</div>
                <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                  {hashRate.toLocaleString()} H/s · {(elapsedMs / 1000).toFixed(2)}s
                </div>
              </div>
            </div>

            {!minedResult && bestPartial && searchMode === 'target-match' && (
              <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-slate-800">
                    Best Partial Lead So Far ({bestPartial.matchedChars} / 40 hex chars matched)
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyMinedSalt(bestPartial.salt, bestPartial.address)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pin Partial Match</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1">Candidate bytes32 Salt</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                        {bestPartial.salt}
                      </code>
                      <CopyButton value={bestPartial.salt} label="Copy" />
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1">Predicted CREATE2 Address</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                        {bestPartial.address}
                      </code>
                      <CopyButton value={bestPartial.address} label="Copy" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {minedResult && (
              <div className="bg-white border border-emerald-200 rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-emerald-800">
                    Match Verified ({minedResult.attempts.toLocaleString()} hashes in {(minedResult.durationMs / 1000).toFixed(2)}s
                    {searchMode === 'target-match' ? ` · ${minedResult.matchedChars}/40 chars matched` : ''})
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyMinedSalt(minedResult.salt, minedResult.address)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pin to Saved Salts</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1">Mined bytes32 Salt</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                        {minedResult.salt}
                      </code>
                      <CopyButton value={minedResult.salt} label="Copy" />
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 mb-1">Resulting CREATE2 Contract Address</div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                        {minedResult.address}
                      </code>
                      <CopyButton value={minedResult.address} label="Copy" />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
