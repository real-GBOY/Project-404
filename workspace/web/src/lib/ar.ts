/*
 * Arabic for the AURIC Workspace interface. Keys are the exact English texts on screen. Clear Modern Standard Arabic
 * for a business tool, Western digits (per the brand guide). Needs a native proofread before clients see it.
 */
export const AR: Record<string, string> = {
  // Date picker
  'Pick a date': 'اختر تاريخًا',
  'Choose a date': 'اختر تاريخًا',
  'Previous month': 'الشهر السابق',
  'Next month': 'الشهر التالي',
  Today: 'اليوم',
  Clear: 'مسح',
  Choose: 'اختر',
  'or later.': 'أو بعده.',
  'or earlier.': 'أو قبله.',
};

/** Texts with numbers or names in them: [pattern on the English text, Arabic built from the match]. */
export const AR_PATTERNS: Array<[RegExp, (m: RegExpExecArray) => string]> = [];
