import { activePack } from './countryPack';
import type { CRMData } from '../types';
import type { VatReturn, VatReturnOptions } from './packs/fiji/vatReturn';

// The VAT return. The figures and the periods come from the country pack in use (Fiji's are in packs/fiji/vatReturn.ts),
// so every screen, export, API and MCP tool that asks here follows the pack. Frilensa doesn't file anything.
export type { VatBasis, VatReturnOptions, VatReturnLine, VatReturn } from './packs/fiji/vatReturn';
export { lineCodeShares } from './packs/fiji/vatReturn';

export const computeVatReturn = (data: CRMData, opts: VatReturnOptions): VatReturn => activePack().tax.computeReturn(data, opts);
export const vatPeriod: typeof import('./packs/fiji/vatReturn').vatPeriod = (kind, today) => activePack().tax.period(kind, today);
