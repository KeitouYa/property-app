/** Vercel refuses requests over 4.5 MB, so this leaves room for the rest of the form. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const FILE_TOO_BIG = "The file is over 4 MB. Split it into smaller files and import each one.";
export const MAX_NAME_LENGTH = 100;
