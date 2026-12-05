/**
 * Green "proceed" button: the next step a staff member takes (Schedule Ocular Visit,
 * On The Way, Arrived at Site, Go to Visit Report, Complete Ocular Visit). QA 2026-12-03.
 * `bg-none` (also on hover) makes cn()/tailwind-merge drop the default Button gradient, so the green shows on hover too.
 */
export const PROCEED_BUTTON_CLASS = 'rounded-xl bg-none bg-emerald-600 text-white hover:bg-none hover:bg-emerald-500 dark:bg-none dark:bg-[#1f7a5b] dark:hover:bg-[#2aa77c]';

/**
 * Gold button, the same gold as the active sidebar item and the selected filter chips (QA 2026-12-05):
 * Customer "Book Appointment", Slot Management "Add Holiday". Dark text on gold for contrast.
 */
export const GOLD_BUTTON_CLASS = 'border border-[#f5b400] bg-none bg-[#f5b400] font-semibold text-[#171b21] shadow-[0_10px_24px_rgba(245,180,0,0.18)] hover:bg-none hover:bg-[#ffc21a] hover:text-[#171b21] dark:border-[#f5b400] dark:bg-none dark:bg-[#f5b400] dark:text-[#171b21] dark:hover:bg-none dark:hover:bg-[#ffc21a] dark:hover:text-[#171b21]';
