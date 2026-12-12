import { createContext, useContext } from 'react';
import type { ViewMode } from '../lib/simpleMode';

/** The mode the signed-in person is looking at. Components use `useSimple()` to choose plain words. */
export const ViewModeContext = createContext<ViewMode>('accountant');
export const useViewMode = () => useContext(ViewModeContext);
export const useSimple = () => useContext(ViewModeContext) === 'simple';
