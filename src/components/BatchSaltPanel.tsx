import { Download, RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { encodePacked, keccak256, type Address, type Hex } from 'viem';
import { computeCreate2, generateRandomBytesHex } from '../lib/saltCrypto';
import { CopyButton } from './CopyButton';

interface BatchSaltPanelProps {
  targetAddress: Address;
  deployerAddress: Address;
  initCodeHash: Hex;
  label: string;
  crossChainProtected: boolean;
}

type BatchMode = 'domain-seq' | 'createx-seq' | 'csprng';

interface BatchRow {
  index: number;
  salt: Hex;
  create2Address: Address | null;
}

export function BatchSaltPanel({
  targetAddress,
  deployerAddress,
  initCodeHash,
  label,
  crossChainProtected,
}: BatchSaltPanelProps) {
  const [mode, setMode] = useState<BatchMode>('createx-seq');
  const [count, setCount] = useState<number>(10);
  const [startIndex, setStartIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [randomSeedCounter, setRandomSeedCounter] = useState(0);

  const rows = useMemo<BatchRow[]>(() => {
    // randomSeedCounter intentionally triggers fresh CSPRNG generation when clicked
    void randomSeedCounter;
    const items: BatchRow[] = [];
    const safeStart = Number.isFinite(startIndex) && startIndex >= 0 ? Math.floor(startIndex) : 0;
    const addrLowerNoPrefix = targetAddress.slice(2).toLowerCase();
    const flagByte = crossChainProtected ? '01' : '00';

    for (let i = 0; i < count; i++) {
      const idx = safeStart + i;
      let salt: Hex;

      if (mode === 'createx-seq') {
        const seqHex = idx.toString(16).padStart(22, '0');
        salt = `0x${addrLowerNoPrefix}${flagByte}${seqHex}` as Hex;
      } else if (mode === 'domain-seq') {
        salt = keccak256(
          encodePacked(['address', 'string', 'uint256'], [targetAddress, label, BigInt(idx)])
        );
      } else {
        const rand = generateRandomBytesHex(32);
        salt = keccak256(encodePacked(['address', 'bytes32'], [targetAddress, rand]));
      }

      items.push({
        index: idx,
        salt,
        create2Address: computeCreate2(deployerAddress, salt, initCodeHash),
      });
    }
    return items;
  }, [
    mode,
    count,
    startIndex,
    targetAddress,
    deployerAddress,
    initCodeHash,
    label,
    crossChainProtected,
    randomSeedCounter,
  ]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.index.toString().includes(q) ||
        r.salt.toLowerCase().includes(q) ||
        (r.create2Address && r.create2Address.toLowerCase().includes(q))
    );
  }, [rows, searchQuery]);

  const downloadFile = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = {
      targetAddress,
      deployerAddress,
      initCodeHash,
      mode,
      generatedAt: new Date().toISOString(),
      salts: filteredRows,
    };
    downloadFile(
      JSON.stringify(payload, null, 2),
      `salts-${targetAddress.slice(0, 8).toLowerCase()}.json`,
      'application/json'
    );
  };

  const handleExportCsv = () => {
    const header = 'index,target_address,deployer_address,salt_bytes32,predicted_create2_address\n';
    const body = filteredRows
      .map(
        (r) =>
          `${r.index},${targetAddress},${deployerAddress},${r.salt},${r.create2Address ?? ''}`
      )
      .join('\n');
    downloadFile(
      header + body,
      `salts-${targetAddress.slice(0, 8).toLowerCase()}.csv`,
      'text/csv'
    );
  };

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Batch Salt Generator
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generate indexed deterministic or CSPRNG bytes32 salts with predicted CREATE2 addresses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            {(
              [
                { id: 'createx-seq', label: 'CreateX Sequence' },
                { id: 'domain-seq', label: 'Keccak Sequence' },
                { id: 'csprng', label: 'CSPRNG Random' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="batch-count" className="text-xs text-slate-600 whitespace-nowrap">
              Count
            </label>
            <select
              id="batch-count"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="h-8 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>

          {mode !== 'csprng' && (
            <div className="flex items-center gap-2">
              <label htmlFor="batch-start" className="text-xs text-slate-600 whitespace-nowrap">
                Start Nonce
              </label>
              <input
                id="batch-start"
                type="number"
                min={0}
                value={startIndex}
                onChange={(e) => setStartIndex(Math.max(0, Number(e.target.value) || 0))}
                className="w-20 h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-900"
              />
            </div>
          )}

          {mode === 'csprng' && (
            <button
              type="button"
              onClick={() => setRandomSeedCounter((c) => c + 1)}
              className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Re-roll Batch</span>
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by salt, nonce, or address..."
            className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4 w-20 text-right font-mono">#</th>
              <th className="py-2.5 px-4">bytes32 Salt</th>
              <th className="py-2.5 px-4">Predicted CREATE2 Address</th>
              <th className="py-2.5 px-4 w-28 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-500">
                  No generated salts match "{searchQuery}".
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => (
                <tr key={row.index} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                    {row.index}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-900 break-all">
                    {row.salt}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {row.create2Address ?? '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <CopyButton value={row.salt} label="Copy" />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
