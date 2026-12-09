'use client';

import * as m from 'motion/react-m';

export const EASE = [0.22, 1, 0.36, 1];

/** Fades and lifts its content into view the first time it scrolls on screen. */
export function Reveal({ as = 'div', delay = 0, y = 16, className, children, ...rest }) {
  const Tag = m[as] || m.div;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.55, ease: EASE, delay }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

const groupVariants = {
  hidden: {},
  show: (stagger = 0.06) => ({ transition: { staggerChildren: stagger } }),
};
const itemVariants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};

/** A list whose children animate in one after another. Pair with <StaggerItem>. */
export function Stagger({ as = 'ul', stagger = 0.06, inView = true, className, children, ...rest }) {
  const Tag = m[as] || m.div;
  const trigger = inView
    ? { whileInView: 'show', viewport: { once: true, amount: 0.1 } }
    : { animate: 'show' };
  return (
    <Tag className={className} variants={groupVariants} custom={stagger} initial="hidden" {...trigger} {...rest}>
      {children}
    </Tag>
  );
}

export function StaggerItem({ as = 'li', className, children, ...rest }) {
  const Tag = m[as] || m.div;
  return (
    <Tag className={className} variants={itemVariants} {...rest}>
      {children}
    </Tag>
  );
}
