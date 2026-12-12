import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/**
 * Renders a modal straight into the page body. A modal drawn inside the sidebar (or any panel with its own
 * stacking order) can never rise above content outside it, which is how the Home search bar ended up on top
 * of the Edit business window. Modals use z-[100]; menus and search results stay below it.
 */
export default function ModalPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}
