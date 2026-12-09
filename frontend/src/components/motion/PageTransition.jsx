'use client';

import { usePathname } from 'next/navigation';
import * as m from 'motion/react-m';

/** A short fade-and-rise each time the dashboard route changes. */
export default function PageTransition({ children, className }) {
  const pathname = usePathname();
  return (
    <m.div
      key={pathname}
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}
