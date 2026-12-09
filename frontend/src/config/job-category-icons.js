import { createElement } from 'react';
import {
  AirVent,
  Hammer,
  PlugZap,
  ShowerHead,
  SprayCan,
  WashingMachine,
  Wrench,
} from 'lucide-react';

// One icon per trade, chosen to show the work itself (a plug for wiring, a
// spray bottle for cleaning) rather than abstract symbols. Keys cover both
// category ids and display names, since both reach this lookup.
const CATEGORY_ICONS = {
  electrical: PlugZap,
  plumbing: ShowerHead,
  carpentry: Hammer,
  cleaning: SprayCan,
  appliance: WashingMachine,
  'appliance repair': WashingMachine,
  hvac: AirVent,
  'ac & hvac': AirVent,
  ac: AirVent,
};

export function getJobCategoryIcon(category) {
  return CATEGORY_ICONS[String(category || '').trim().toLocaleLowerCase()] || Wrench;
}

/** Renders the icon for a job category (a static component, safe to use in render). */
export function CategoryIcon({ category, ...props }) {
  return createElement(getJobCategoryIcon(category), { 'aria-hidden': true, strokeWidth: 1.75, ...props });
}

const BADGE_SIZES = {
  sm: ['h-9 w-9 rounded-lg', 'h-[18px] w-[18px]'],
  md: ['h-11 w-11 rounded-xl', 'h-5 w-5'],
  lg: ['h-14 w-14 rounded-2xl', 'h-7 w-7'],
};

/**
 * The category icon on a brand tile. `selected` switches to the solid
 * green-800 tile used for the chosen option in pickers.
 */
export function CategoryBadge({ category, size = 'md', selected = false, className = '' }) {
  const [box, icon] = BADGE_SIZES[size] || BADGE_SIZES.md;
  const tone = selected
    ? 'bg-green-800 text-white ring-green-800'
    : 'bg-green-50 text-green-800 ring-green-100 group-hover:bg-green-100';
  return createElement(
    'span',
    { className: `inline-flex shrink-0 items-center justify-center ring-1 ring-inset transition-colors ${box} ${tone} ${className}` },
    createElement(getJobCategoryIcon(category), { className: icon, strokeWidth: 1.75, 'aria-hidden': true }),
  );
}
