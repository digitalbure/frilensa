import { useModules } from '../components/ModuleGuard';
import { sharedWorkspace } from './db';
import { tabVisible, type FocusProfile } from './focusProfile';
import { simpleTabVisible } from './simpleMode';
import { useSimple } from '../components/ViewModeContext';

/** The main screens this person can see right now: the walkthrough's choices, switched-off modules and shared books applied.
 * Same rule as the phone bar and the sidebar use. */
export function useVisibleTabs(focus: FocusProfile | undefined): string[] {
  const modules = useModules();
  const shared = !!sharedWorkspace();
  const simple = useSimple();
  const ids = ['dashboard', 'billing', 'clients', 'projects', 'bookings', 'catalogue', 'services', 'marketplace', 'directory', 'assistant', 'settings'];
  return ids.filter(id => {
    if (!tabVisible(focus, id)) return false;
    if (simple && !simpleTabVisible(id)) return false;
    if (shared && ['marketplace', 'directory', 'assistant', 'bookings'].includes(id)) return false;
    if (id === 'bookings') return modules.bookingEngine.enabled;
    if (id === 'marketplace') return modules.marketplace.enabled;
    if (id === 'projects') return modules.projects.enabled;
    if (id === 'services') return modules.bookkeeping.enabled;
    if (id === 'assistant') return modules.assistant.enabled;
    if (id === 'directory') return modules.directory.enabled;
    return true;
  });
}
