'use client';

import { LazyMotion, MotionConfig } from 'motion/react';

const loadFeatures = () => import('./features').then((mod) => mod.default);

/**
 * Motion (framer-motion) with LazyMotion: pages ship only the tiny `m`
 * component; the animation engine (~15 KB) loads after hydration.
 * `reducedMotion="user"` turns movement off for people who ask their
 * OS for reduced motion (opacity fades still run).
 */
export default function MotionProvider({ children }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
