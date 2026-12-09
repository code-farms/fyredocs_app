/**
 * Upload specs for exam forms, used by the exam photo/signature resize tool
 * and its prerendered landing pages.
 *
 * Pure data (no imports): vite.config.ts imports it at build time, and it is
 * copied verbatim into fyredocs_app/src/content/exam/ — keep both identical.
 * Numbers come from the official notices linked per exam, the same sources
 * as the blog post exam-form-upload-size-limits. Update both together; the
 * spec test checks they agree.
 */

export type ExamAsset = 'photo' | 'signature';

export interface AssetSpec {
  /** Output size in pixels. */
  width: number;
  height: number;
  /** Accepted file size, 1 KB = 1024 bytes as the portals count it. */
  minKB: number;
  maxKB: number;
  /** What the notice says about dimensions, shown next to our default. */
  dimensionsNote: string;
  /** True when the notice fixes no pixel size and the default is ours. */
  defaultSize?: boolean;
  /** Replaces the generic "notice fixes no pixel size" line for this default. */
  defaultNote?: string;
  /**
   * True when the current notice takes no upload for this asset and the
   * numbers come from an older notice (kept for forms that still ask). Such
   * an asset needs a defaultNote and an exam note explaining it.
   */
  outsideNotice?: boolean;
}

export interface ExamSpec {
  slug: string;
  /** Short name, e.g. "UPSC". */
  name: string;
  fullName: string;
  assets: Partial<Record<ExamAsset, AssetSpec>>;
  /** Extra context for an asset (e.g. SSC captures the photo live). */
  notes?: Partial<Record<ExamAsset, string>>;
  source: { label: string; url: string };
  checkedOn: string;
}

export const EXAM_SPECS_CHECKED = '2026-11-26';

export const EXAM_SPECS: readonly ExamSpec[] = [
  {
    slug: 'upsc',
    name: 'UPSC',
    fullName: 'UPSC online application',
    assets: {
      photo: { width: 550, height: 550, minKB: 20, maxKB: 300, dimensionsNote: '550 × 550 px to 1000 × 1000 px' },
      signature: { width: 350, height: 350, minKB: 20, maxKB: 300, dimensionsNote: '350 × 350 px to 500 × 500 px' },
    },
    source: { label: 'UPSC Technical FAQs, Q42–Q46', url: 'https://upsconline.gov.in/upsc/OTRP/candidate/FAQs.pdf' },
    checkedOn: EXAM_SPECS_CHECKED,
  },
  {
    slug: 'ssc',
    name: 'SSC',
    fullName: 'SSC CGL 2026',
    assets: {
      photo: {
        width: 350,
        height: 450,
        minKB: 20,
        maxKB: 50,
        dimensionsNote: 'Older SSC spec: 3.5 × 4.5 cm, 20–50 KB',
        defaultSize: true,
        outsideNotice: true,
        defaultNote: "SSC's current notice takes no photo upload; this is the older SSC size",
      },
      signature: {
        width: 300,
        height: 100,
        minKB: 10,
        maxKB: 20,
        dimensionsNote: 'About 6.0 × 2.0 cm (Annexure-IV also says 4.0 × 2.0 cm)',
        defaultSize: true,
      },
    },
    notes: {
      photo:
        'SSC CGL 2026 captures your photo live through your webcam or phone while you fill the form. If a form still asks for a photo file, this default follows the older SSC spec.',
    },
    source: {
      label: 'SSC CGL 2026 notice (21 May 2026)',
      url: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_cgl_2026.pdf',
    },
    checkedOn: EXAM_SPECS_CHECKED,
  },
  {
    slug: 'ibps',
    name: 'IBPS',
    fullName: 'IBPS PO and Clerk',
    assets: {
      photo: { width: 200, height: 230, minKB: 20, maxKB: 50, dimensionsNote: '4.5 × 3.5 cm (200 × 230 px preferred)' },
      signature: { width: 140, height: 60, minKB: 10, maxKB: 20, dimensionsNote: '140 × 60 px preferred' },
    },
    source: {
      label: 'IBPS CRP PO/MT-XVI notification, Annexure III',
      url: 'https://www.ibps.in/wp-content/uploads/Detailed-Notification_CRP-PO-XVI_Final_V1_30.06.2026.pdf',
    },
    checkedOn: EXAM_SPECS_CHECKED,
  },
  {
    slug: 'neet',
    name: 'NEET',
    fullName: 'NEET (UG) 2026',
    assets: {
      photo: {
        width: 350,
        height: 450,
        minKB: 10,
        maxKB: 200,
        dimensionsNote: 'Not stated (face about 80%, white background)',
        defaultSize: true,
      },
      signature: { width: 350, height: 150, minKB: 10, maxKB: 100, dimensionsNote: 'Not stated', defaultSize: true },
    },
    source: {
      label: 'NTA NEET (UG) 2026 Information Bulletin, pp. 16–17',
      url: 'https://cdnbbsr.s3waas.gov.in/s37bc1ec1d9c3426357e69acd5bf320061/uploads/2026/02/202602231394640855.pdf',
    },
    checkedOn: EXAM_SPECS_CHECKED,
  },
  {
    slug: 'jee',
    name: 'JEE Main',
    fullName: 'JEE (Main) 2027',
    assets: {
      photo: {
        width: 350,
        height: 450,
        minKB: 10,
        maxKB: 200,
        dimensionsNote: 'Not stated (colour, face about 80% with ears visible, white background)',
        defaultSize: true,
      },
      signature: { width: 350, height: 150, minKB: 10, maxKB: 100, dimensionsNote: 'Not stated', defaultSize: true },
    },
    source: {
      label: 'NTA JEE (Main) 2027 Information Bulletin, pp. 8–9',
      url: 'https://cdnbbsr.s3waas.gov.in/s3f8e59f4b2fe7c5705bf878bbd494ccdf/uploads/2026/10/202610241890224107.pdf',
    },
    checkedOn: EXAM_SPECS_CHECKED,
  },
];

export const getExamSpec = (slug: string | undefined): ExamSpec | undefined =>
  EXAM_SPECS.find((e) => e.slug === slug);

export const EXAM_ASSETS: readonly ExamAsset[] = ['photo', 'signature'];
