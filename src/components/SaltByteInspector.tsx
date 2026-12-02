import type { GeneratedSaltItem } from '../lib/saltCrypto';
import { CopyButton } from './CopyButton';

interface SaltByteInspectorProps {
  selectedSalt: GeneratedSaltItem;
  predictedCreate2Address: string | null;
  deployerAddress: string;
}

export function SaltByteInspector({
  selectedSalt,
  predictedCreate2Address,
  deployerAddress,
}: SaltByteInspectorProps) {
  const rawHex = selectedSalt.salt.slice(2);
  const bytePairs: string[] = [];
  for (let i = 0; i < 64; i += 2) {
    bytePairs.push(rawHex.slice(i, i + 2));
  }

  const getByteTone = (index: number) => {
    if (selectedSalt.id === 'createx-permissioned') {
      if (index < 20) return 'bg-blue-50 text-blue-900 border-blue-200';
      if (index === 20) return 'bg-amber-50 text-amber-900 border-amber-200';
      return 'bg-slate-100 text-slate-800 border-slate-200';
    }
    if (selectedSalt.id === 'left-padded') {
      return index < 12
        ? 'bg-slate-50 text-slate-400 border-slate-200'
        : 'bg-blue-50 text-blue-900 border-blue-200';
    }
    if (selectedSalt.id === 'right-padded') {
      return index < 20
        ? 'bg-blue-50 text-blue-900 border-blue-200'
        : 'bg-slate-50 text-slate-400 border-slate-200';
    }
    return 'bg-slate-50 text-slate-800 border-slate-200';
  };

  return (
    <section
      aria-label="32-Byte Salt Structural Breakdown"
      className="bg-white border border-slate-200 rounded-lg"
    >
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            Selected Salt Anatomy · {selectedSalt.name}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono truncate">
            {selectedSalt.formula}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <CopyButton value={selectedSalt.salt} label="Copy bytes32" variant="primary" />
        </div>
      </div>

      <div className="p-5 space-y-5">
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Full 32-Byte Hexadecimal Value</span>
            <span className="font-mono tabular-nums">66 chars · 256 bits</span>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 font-mono text-sm text-slate-900 break-all select-all">
            {selectedSalt.salt}
          </div>
        </div>

        {selectedSalt.segments && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {selectedSalt.segments.map((seg) => (
              <div
                key={seg.label}
                className="border border-slate-200 rounded-md px-3.5 py-2.5 bg-slate-50/50"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">{seg.label}</span>
                  <span className="font-mono tabular-nums">{seg.bytes}</span>
                </div>
                <div className="font-mono text-xs text-slate-900 mt-1 break-all">
                  0x{seg.hex}
                </div>
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-2.5">
            <span>Byte Offset Matrix (00–31)</span>
            {selectedSalt.id === 'createx-permissioned' && (
              <span>
                Bytes 00–19: Address · Byte 20: Guard Flag · Bytes 21–31: Entropy
              </span>
            )}
          </div>
          <div className="grid grid-cols-8 sm:grid-cols-16 gap-1.5">
            {bytePairs.map((byte, idx) => (
              <div
                key={idx}
                title={`Byte ${idx}: 0x${byte}`}
                className={`border rounded px-1 py-1 text-center font-mono tabular-nums ${getByteTone(idx)}`}
              >
                <div className="text-[10px] opacity-60 leading-none mb-0.5">
                  {idx.toString().padStart(2, '0')}
                </div>
                <div className="text-xs font-medium leading-tight">{byte}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500">
              Preview CREATE2 Address (Deployer {deployerAddress.slice(0, 6)}...{deployerAddress.slice(-4)})
            </div>
            <div className="font-mono text-sm font-medium text-slate-900 mt-0.5 break-all">
              {predictedCreate2Address ?? 'Invalid initCodeHash'}
            </div>
          </div>
          {predictedCreate2Address && (
            <CopyButton value={predictedCreate2Address} label="Copy Address" />
          )}
        </div>
      </div>
    </section>
  );
}
