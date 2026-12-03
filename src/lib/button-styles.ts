/**
 * Green "proceed" button: the next step a staff member takes (Schedule Ocular Visit,
 * On The Way, Arrived at Site, Go to Visit Report, Complete Ocular Visit). QA 2026-12-03.
 * `bg-none` (also on hover) makes cn()/tailwind-merge drop the default Button gradient, so the green shows on hover too.
 */
export const PROCEED_BUTTON_CLASS = 'rounded-xl bg-none bg-emerald-600 text-white hover:bg-none hover:bg-emerald-500 dark:bg-none dark:bg-[#1f7a5b] dark:hover:bg-[#2aa77c]';
