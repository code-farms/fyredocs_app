/**
 * Text-stamp limits for watermark text, page-number formats and edit-pdf text
 * (Stage 2 M2.3). The server refuses anything longer with 400 INVALID_OPTIONS,
 * so the inputs are capped to the same numbers.
 *
 * Same numbers as the backend's shared/config/stamp_limits.go (and the other
 * client's src/config/stampLimits.ts). Counts are characters (code points); for
 * English and the Indian scripts these equal JavaScript string length.
 */
export const STAMP_MAX_TEXT_CHARS = 512;
export const STAMP_MAX_FORMAT_CHARS = 64;
export const STAMP_MAX_ANNOTATIONS = 200;
export const STAMP_MAX_ANNOTATION_CHARS = 1000;
