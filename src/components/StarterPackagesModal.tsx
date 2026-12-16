// Offers the starter packages (Documentary Sound Day, the same with Marine, Travel Day) made from items already in the catalogue.
// Each row shows its Fiji and International price, worked out from those items. Nothing is added until Confirm, and no price is invented.
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CRMData } from '../types';
import { starterProposals } from '../lib/packages';
import { formatMoney } from '../lib/format';
import { showToast } from '../lib/toast';
import { PACK_CURRENCY, PACK_VAT_RATE } from '../lib/countryPack';

export default function StarterPackagesModal({ data, onClose, onUpdateData }: { data: CRMData; onClose: () => void; onUpdateData: (d: CRMData) => void }) {
  const business = data.businesses.find(b => b.id === data.activeBusinessId) || data.businesses[0];
  const home = data.userProfile?.defaultCurrency || PACK_CURRENCY;
  const stamp = useMemo(() => Date.now(), []);
  const proposals = useMemo(() => starterProposals(data.services, business, home, data.userProfile?.defaultVatRate ?? PACK_VAT_RATE, i => `svc-${stamp}-pk${i}`), [data.services, business, home, data.userProfile?.defaultVatRate, stamp]);
  const ready = proposals.filter(p => p.pkg);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(ready.map(p => [p.key, true])));
  const chosen = ready.filter(p => on[p.key]);

  const confirm = () => {
    onUpdateData({ ...data, services: [...data.services, ...chosen.map(p => p.pkg!)] });
    showToast(`Added ${chosen.length} package${chosen.length === 1 ? '' : 's'}.`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Starter packages" data-testid="starter-packages">
      <div className="bg-white w-full sm:max-w-xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">Starter packages</h2>
            <p className="text-xs text-slate-500 mt-0.5">Made only from items already in your catalogue and priced by them: Fiji prices are your base rates, International prices come from the International production condition. Edit a package afterwards to give it a fixed price. Nothing is added until you press Confirm.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 overflow-y-auto">
          <ul className="divide-y divide-slate-100" data-testid="starter-rows">
            {proposals.map(p => (
              <li key={p.key} className="py-2 grid grid-cols-[auto_1fr] gap-x-2">
                <input type="checkbox" disabled={!p.pkg} checked={!!on[p.key]} onChange={e => setOn({ ...on, [p.key]: e.target.checked })} aria-label={`Add ${p.name}`} className="mt-1" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">{p.name}</p>
                  {p.pkg ? (
                    <p className="text-[11px] text-slate-500">Fiji {formatMoney(p.fiji || 0, home)} before VAT{p.international !== undefined ? ` · International ${formatMoney(p.international, p.internationalCurrency || home)}` : ''} per {p.pkg.packageUnit}</p>
                  ) : (
                    <p className="text-[11px] text-amber-700">Needs these items in your catalogue first: {p.missing.join('; ')}.</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{chosen.length} of {ready.length} included</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
            <button type="button" onClick={confirm} disabled={!chosen.length} data-testid="starter-confirm" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer">Confirm</button>
          </div>
        </div>
      </div>
    </div>
  );
}
