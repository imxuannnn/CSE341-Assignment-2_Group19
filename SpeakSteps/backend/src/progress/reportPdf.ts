import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import type {
  ClassProgressReportDto,
  IndividualStudentReportDto,
  ReportPronunciationStatus,
} from './reportTypes.ts';

export interface PdfRenderOptions {
  /** Force built-in Helvetica + WinAnsi transliteration (used by cross-platform unit tests). */
  forceWinAnsiFallback?: boolean;
}

interface FontPair {
  regularPath: string;
  boldPath: string;
}

const CANDIDATE_UNICODE_FONTS: ReadonlyArray<FontPair> = [
  // Windows
  {
    regularPath: 'C:\\Windows\\Fonts\\arial.ttf',
    boldPath: 'C:\\Windows\\Fonts\\arialbd.ttf',
  },
  // Linux (Debian/Ubuntu)
  {
    regularPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    boldPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  },
  {
    regularPath: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    boldPath: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  },
  // macOS
  {
    regularPath: '/System/Library/Fonts/Supplemental/Arial.ttf',
    boldPath: '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  },
];

function findUnicodeFontPair(): FontPair | null {
  for (const pair of CANDIDATE_UNICODE_FONTS) {
    try {
      if (fs.existsSync(pair.regularPath) && fs.existsSync(pair.boldPath)) {
        return pair;
      }
    } catch {
      // Ignore fs access errors
    }
  }
  return null;
}

const IPA_TO_WINANSI_MAP: ReadonlyArray<[RegExp, string]> = [
  [/tʃ/g, 'ch'],
  [/dʒ/g, 'jh'],
  [/eɪ/g, 'ey'],
  [/aɪ/g, 'ay'],
  [/ɔɪ/g, 'oy'],
  [/aʊ/g, 'aw'],
  [/oʊ|əʊ/g, 'ow'],
  [/θ/g, 'th'],
  [/ð/g, 'dh'],
  [/ʃ/g, 'sh'],
  [/ʒ/g, 'zh'],
  [/ŋ/g, 'ng'],
  [/æ/g, 'ae'],
  [/ɑː|ɑ/g, 'ah'],
  [/ɒ/g, 'oh'],
  [/ɔː|ɔ/g, 'aw'],
  [/ɚ|ɝ|ɜː|ɜ/g, 'er'],
  [/ə/g, 'uh'],
  [/ʌ/g, 'uh'],
  [/ʊ/g, 'uu'],
  [/uː/g, 'oo'],
  [/ɪ/g, 'ih'],
  [/iː/g, 'ee'],
  [/ɛ/g, 'eh'],
  [/ɹ/g, 'r'],
  [/ɡ/g, 'g'],
  [/ː/g, ':'],
  [/ˈ/g, "'"],
  [/ˌ/g, ','],
  [/[—–]/g, '-'],
  [/[•·]/g, '*'],
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"],
  [/→/g, '->'],
  [/≥/g, '>='],
  [/≤/g, '<='],
  [/…/g, '...'],
];

/**
 * Deterministic WinAnsi-safe formatter so built-in PDFKit Helvetica never emits garbled glyphs
 * for IPA symbols (`/θ/`, `/ʃ/`, `/æ/`, `/ŋ/`, `/ə/`) or typographic punctuation (`—`, `•`).
 */
export function toWinAnsiSafeText(input: string): string {
  if (!input) return '';
  let out = input;
  for (const [pattern, replacement] of IPA_TO_WINANSI_MAP) {
    out = out.replace(pattern, replacement);
  }
  // Replace any remaining codepoints outside printable ASCII + Latin-1 range
  let sanitized = '';
  for (const ch of out) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      sanitized += ch;
    } else {
      sanitized += '?';
    }
  }
  return sanitized;
}

const PAGE_WIDTH = 595.28; // A4 portrait width in points
const PAGE_HEIGHT = 841.89; // A4 portrait height in points
const MARGIN_X = 44;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 52;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const MAX_CONTENT_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

const COLORS = {
  ink: '#0f172a',
  muted: '#475569',
  subtle: '#64748b',
  border: '#cbd5e1',
  lightBorder: '#e2e8f0',
  headerBg: '#f8fafc',
  accent: '#1e3a8a',
  consistentText: '#166534',
  consistentBg: '#dcfce7',
  practisingText: '#1e40af',
  practisingBg: '#dbeafe',
  needsFocusText: '#9a3412',
  needsFocusBg: '#ffedd5',
  unassessedText: '#475569',
  unassessedBg: '#f1f5f9',
};

function statusColors(status: ReportPronunciationStatus): { text: string; bg: string } {
  switch (status) {
    case 'Consistent':
      return { text: COLORS.consistentText, bg: COLORS.consistentBg };
    case 'Practising':
      return { text: COLORS.practisingText, bg: COLORS.practisingBg };
    case 'Needs Focus':
      return { text: COLORS.needsFocusText, bg: COLORS.needsFocusBg };
    default:
      return { text: COLORS.unassessedText, bg: COLORS.unassessedBg };
  }
}

function formatPct(val: number | null, fallback = 'Not Yet Assessed'): string {
  if (val === null || !Number.isFinite(val)) return fallback;
  return `${val}%`;
}

function formatDuration(seconds: number | null, available: boolean): string {
  if (!available || seconds === null || seconds <= 0) return 'Unavailable';
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (mins === 0) return `${rem}s`;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

interface PdfContext {
  doc: PDFKit.PDFDocument;
  fontRegular: string;
  fontBold: string;
  txt: (s: string) => string;
}

function createPdfContext(title: string, options?: PdfRenderOptions): {
  ctx: PdfContext;
  finalize: (footerLeft: string) => Promise<Buffer>;
} {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margins: {
      top: MARGIN_TOP,
      bottom: MARGIN_BOTTOM,
      left: MARGIN_X,
      right: MARGIN_X,
    },
    bufferPages: true,
    info: {
      Title: title,
      Author: 'SpeakSteps Progress & Reports',
      Creator: 'SpeakSteps Platform',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const fontPair = options?.forceWinAnsiFallback ? null : findUnicodeFontPair();
  let fontRegular = 'Helvetica';
  let fontBold = 'Helvetica-Bold';
  let useUnicodeFont = false;

  if (fontPair) {
    try {
      doc.registerFont('ReportSans', fontPair.regularPath);
      doc.registerFont('ReportSans-Bold', fontPair.boldPath);
      fontRegular = 'ReportSans';
      fontBold = 'ReportSans-Bold';
      useUnicodeFont = true;
    } catch {
      fontRegular = 'Helvetica';
      fontBold = 'Helvetica-Bold';
      useUnicodeFont = false;
    }
  }

  const txt = (value: string): string => (useUnicodeFont ? value : toWinAnsiSafeText(value));

  const finalize = (footerLeft: string): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      for (let i = 0; i < totalPages; i += 1) {
        doc.switchToPage(range.start + i);
        // Save/restore bottom margin temporarily so footer writes never trigger extra pages
        const prevBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;

        doc
          .save()
          .moveTo(MARGIN_X, PAGE_HEIGHT - 36)
          .lineTo(PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 36)
          .lineWidth(0.5)
          .strokeColor(COLORS.lightBorder)
          .stroke()
          .restore();

        doc
          .font(fontRegular)
          .fontSize(8)
          .fillColor(COLORS.subtle)
          .text(txt(footerLeft), MARGIN_X, PAGE_HEIGHT - 29, {
            width: CONTENT_WIDTH * 0.7,
            lineBreak: false,
          });

        doc
          .font(fontRegular)
          .fontSize(8)
          .fillColor(COLORS.subtle)
          .text(txt(`Page ${i + 1} of ${totalPages}`), MARGIN_X, PAGE_HEIGHT - 29, {
            width: CONTENT_WIDTH,
            align: 'right',
            lineBreak: false,
          });

        doc.page.margins.bottom = prevBottom;
      }

      doc.end();
    });

  return {
    ctx: { doc, fontRegular, fontBold, txt },
    finalize,
  };
}

function ensureSpace(ctx: PdfContext, neededHeight: number): void {
  if (ctx.doc.y + neededHeight > MAX_CONTENT_Y) {
    ctx.doc.addPage();
    ctx.doc.y = MARGIN_TOP;
  }
}

function drawDocumentHeader(
  ctx: PdfContext,
  params: {
    institutionName: string;
    reportTitle: string;
    subtitle: string;
    periodLabel: string;
    generatedIso: string;
  },
): void {
  const { doc, fontRegular, fontBold, txt } = ctx;

  doc
    .font(fontBold)
    .fontSize(9)
    .fillColor(COLORS.accent)
    .text(txt(params.institutionName.toUpperCase()), MARGIN_X, MARGIN_TOP, {
      width: CONTENT_WIDTH,
    });

  doc
    .moveDown(0.2)
    .font(fontBold)
    .fontSize(17)
    .fillColor(COLORS.ink)
    .text(txt(params.reportTitle), MARGIN_X, doc.y, { width: CONTENT_WIDTH });

  doc
    .moveDown(0.15)
    .font(fontRegular)
    .fontSize(10)
    .fillColor(COLORS.muted)
    .text(
      txt(`${params.subtitle}   |   Reporting Period: ${params.periodLabel}   |   Generated: ${formatShortDate(params.generatedIso)}`),
      MARGIN_X,
      doc.y,
      { width: CONTENT_WIDTH },
    );

  const lineY = doc.y + 8;
  doc
    .save()
    .moveTo(MARGIN_X, lineY)
    .lineTo(PAGE_WIDTH - MARGIN_X, lineY)
    .lineWidth(1.2)
    .strokeColor(COLORS.accent)
    .stroke()
    .restore();

  doc.y = lineY + 12;
}

function drawSectionHeading(ctx: PdfContext, code: string, title: string): void {
  ensureSpace(ctx, 42);
  const { doc, fontBold, txt } = ctx;
  doc.y += 6;

  doc
    .font(fontBold)
    .fontSize(11.5)
    .fillColor(COLORS.accent)
    .text(txt(`${code}. ${title}`), MARGIN_X, doc.y, { width: CONTENT_WIDTH });

  const lineY = doc.y + 3;
  doc
    .save()
    .moveTo(MARGIN_X, lineY)
    .lineTo(PAGE_WIDTH - MARGIN_X, lineY)
    .lineWidth(0.6)
    .strokeColor(COLORS.border)
    .stroke()
    .restore();

  doc.y = lineY + 7;
}

function drawKeyValueGrid(
  ctx: PdfContext,
  pairs: ReadonlyArray<{ label: string; value: string }>,
  columns = 3,
): void {
  const { doc, fontRegular, fontBold, txt } = ctx;
  const colWidth = CONTENT_WIDTH / columns;
  const rows = Math.ceil(pairs.length / columns);
  const rowHeight = 32;

  ensureSpace(ctx, rows * rowHeight + 10);
  const startY = doc.y;
  const boxHeight = rows * rowHeight + 8;

  doc
    .save()
    .roundedRect(MARGIN_X, startY, CONTENT_WIDTH, boxHeight, 4)
    .fillAndStroke(COLORS.headerBg, COLORS.lightBorder)
    .restore();

  for (let i = 0; i < pairs.length; i += 1) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const cellX = MARGIN_X + col * colWidth + 10;
    const cellY = startY + 6 + row * rowHeight;
    const item = pairs[i]!;

    doc
      .font(fontRegular)
      .fontSize(7.5)
      .fillColor(COLORS.subtle)
      .text(txt(item.label.toUpperCase()), cellX, cellY, {
        width: colWidth - 16,
        lineBreak: false,
      });

    doc
      .font(fontBold)
      .fontSize(9.5)
      .fillColor(COLORS.ink)
      .text(txt(item.value), cellX, cellY + 11, {
        width: colWidth - 16,
        lineBreak: false,
      });
  }

  doc.y = startY + boxHeight + 8;
}

interface TableColumn {
  header: string;
  width: number;
  align?: 'left' | 'center' | 'right';
}

interface TableCell {
  text: string;
  statusBadge?: ReportPronunciationStatus;
  bold?: boolean;
}

function drawTable(
  ctx: PdfContext,
  columns: ReadonlyArray<TableColumn>,
  rows: ReadonlyArray<ReadonlyArray<TableCell>>,
): void {
  const { doc, fontRegular, fontBold, txt } = ctx;
  const padX = 5;
  const padY = 5;
  const headerHeight = 20;

  const drawHeader = () => {
    const y = doc.y;
    doc
      .save()
      .rect(MARGIN_X, y, CONTENT_WIDTH, headerHeight)
      .fillAndStroke(COLORS.headerBg, COLORS.border)
      .restore();

    let x = MARGIN_X;
    for (const col of columns) {
      doc
        .font(fontBold)
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(txt(col.header), x + padX, y + 6, {
          width: col.width - padX * 2,
          align: col.align ?? 'left',
          lineBreak: false,
        });
      x += col.width;
    }
    doc.y = y + headerHeight;
  };

  ensureSpace(ctx, headerHeight + 26);
  drawHeader();

  for (const row of rows) {
    // Measure row height so we never cut a row across pages
    let maxCellHeight = 14;
    for (let c = 0; c < columns.length; c += 1) {
      const col = columns[c]!;
      const cell = row[c] ?? { text: '' };
      doc.font(cell.bold ? fontBold : fontRegular).fontSize(8.5);
      const h = doc.heightOfString(txt(cell.text), {
        width: Math.max(20, col.width - padX * 2),
      });
      if (h > maxCellHeight) maxCellHeight = h;
    }
    const rowHeight = Math.max(20, Math.ceil(maxCellHeight + padY * 2));

    if (doc.y + rowHeight > MAX_CONTENT_Y) {
      doc.addPage();
      doc.y = MARGIN_TOP;
      drawHeader();
    }

    const rowY = doc.y;
    doc
      .save()
      .rect(MARGIN_X, rowY, CONTENT_WIDTH, rowHeight)
      .strokeColor(COLORS.lightBorder)
      .lineWidth(0.5)
      .stroke()
      .restore();

    let x = MARGIN_X;
    for (let c = 0; c < columns.length; c += 1) {
      const col = columns[c]!;
      const cell = row[c] ?? { text: '' };

      if (cell.statusBadge) {
        const sc = statusColors(cell.statusBadge);
        const badgeText = txt(cell.text);
        doc.font(fontBold).fontSize(7.5);
        const badgeWidth = Math.min(col.width - 8, doc.widthOfString(badgeText) + 12);
        const badgeX =
          col.align === 'center'
            ? x + (col.width - badgeWidth) / 2
            : x + padX;
        doc
          .save()
          .roundedRect(badgeX, rowY + padY - 1, badgeWidth, 14, 3)
          .fill(sc.bg)
          .restore();
        doc
          .font(fontBold)
          .fontSize(7.5)
          .fillColor(sc.text)
          .text(badgeText, badgeX, rowY + padY + 2, {
            width: badgeWidth,
            align: 'center',
            lineBreak: false,
          });
      } else {
        doc
          .font(cell.bold ? fontBold : fontRegular)
          .fontSize(8.5)
          .fillColor(COLORS.ink)
          .text(txt(cell.text), x + padX, rowY + padY, {
            width: Math.max(20, col.width - padX * 2),
            align: col.align ?? 'left',
          });
      }
      x += col.width;
    }
    doc.y = rowY + rowHeight;
  }

  doc.y += 6;
}

function drawParagraph(ctx: PdfContext, text: string, muted = false): void {
  const { doc, fontRegular, txt } = ctx;
  const safe = txt(text);
  doc.font(fontRegular).fontSize(9);
  const h = doc.heightOfString(safe, { width: CONTENT_WIDTH });
  ensureSpace(ctx, h + 6);
  doc
    .fillColor(muted ? COLORS.muted : COLORS.ink)
    .text(safe, MARGIN_X, doc.y, { width: CONTENT_WIDTH });
  doc.y += 4;
}

function drawBulletList(ctx: PdfContext, items: ReadonlyArray<string>): void {
  const { doc, fontRegular, txt } = ctx;
  for (const item of items) {
    const safe = txt(`- ${item}`);
    doc.font(fontRegular).fontSize(8.8);
    const h = doc.heightOfString(safe, { width: CONTENT_WIDTH - 8 });
    ensureSpace(ctx, h + 4);
    doc
      .fillColor(COLORS.ink)
      .text(safe, MARGIN_X + 6, doc.y, { width: CONTENT_WIDTH - 6 });
    doc.y += 2;
  }
  doc.y += 3;
}

function drawRemarksBox(ctx: PdfContext, label: string, content: string): void {
  const { doc, fontRegular, fontBold, txt } = ctx;
  const safeContent = content.trim()
    ? txt(content.trim())
    : txt('(Space reserved for teacher observations and follow-up notes)');

  doc.font(fontRegular).fontSize(9);
  const textHeight = doc.heightOfString(safeContent, { width: CONTENT_WIDTH - 20 });
  const boxHeight = Math.max(58, textHeight + 24);
  ensureSpace(ctx, boxHeight + 20);

  doc
    .font(fontBold)
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text(txt(label), MARGIN_X, doc.y, { width: CONTENT_WIDTH });
  doc.y += 3;

  const boxY = doc.y;
  doc
    .save()
    .roundedRect(MARGIN_X, boxY, CONTENT_WIDTH, boxHeight, 4)
    .strokeColor(COLORS.border)
    .lineWidth(0.8)
    .stroke()
    .restore();

  doc
    .font(fontRegular)
    .fontSize(9)
    .fillColor(content.trim() ? COLORS.ink : COLORS.subtle)
    .text(safeContent, MARGIN_X + 10, boxY + 8, {
      width: CONTENT_WIDTH - 20,
    });

  doc.y = boxY + boxHeight + 8;
}

function drawVectorTrendChart(
  ctx: PdfContext,
  points: ReadonlyArray<{ sequence: number; attemptedAt: string; targetWord: string; accuracyScore: number }>,
): void {
  const { doc, fontRegular, fontBold, txt } = ctx;
  const chartHeight = 128;
  ensureSpace(ctx, chartHeight + 18);

  const boxY = doc.y;
  doc
    .save()
    .roundedRect(MARGIN_X, boxY, CONTENT_WIDTH, chartHeight, 4)
    .fillAndStroke('#ffffff', COLORS.border)
    .restore();

  if (points.length < 2) {
    const message =
      points.length === 1
        ? `Only 1 valid AI assessment recorded (${points[0]!.targetWord}: ${points[0]!.accuracyScore}%). At least 2 valid assessments are required to plot an improvement trend.`
        : 'Not Enough Assessment Data to display a pronunciation improvement trend for this period.';
    doc
      .font(fontRegular)
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text(txt(message), MARGIN_X + 20, boxY + 52, {
        width: CONTENT_WIDTH - 40,
        align: 'center',
      });
    doc.y = boxY + chartHeight + 8;
    return;
  }

  const plotLeft = MARGIN_X + 42;
  const plotRight = MARGIN_X + CONTENT_WIDTH - 18;
  const plotTop = boxY + 16;
  const plotBottom = boxY + chartHeight - 26;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;

  // Horizontal reference grid lines (0%, 50%, 80%, 100%)
  for (const tick of [0, 50, 80, 100]) {
    const y = plotBottom - (tick / 100) * plotHeight;
    doc
      .save()
      .moveTo(plotLeft, y)
      .lineTo(plotRight, y)
      .lineWidth(tick === 80 ? 0.7 : 0.4)
      .strokeColor(tick === 80 ? '#93c5fd' : COLORS.lightBorder)
      .stroke()
      .restore();

    doc
      .font(fontRegular)
      .fontSize(7)
      .fillColor(COLORS.subtle)
      .text(txt(`${tick}%`), MARGIN_X + 6, y - 4, {
        width: 30,
        align: 'right',
        lineBreak: false,
      });
  }

  const displayed = points.length > 20 ? points.slice(points.length - 20) : points;
  const coords = displayed.map((pt, idx) => {
    const x =
      displayed.length === 1
        ? plotLeft + plotWidth / 2
        : plotLeft + (idx / (displayed.length - 1)) * plotWidth;
    const clamped = Math.max(0, Math.min(100, pt.accuracyScore));
    const y = plotBottom - (clamped / 100) * plotHeight;
    return { x, y, pt };
  });

  // Polyline
  doc.save().lineWidth(1.6).strokeColor(COLORS.accent);
  coords.forEach((c, idx) => {
    if (idx === 0) doc.moveTo(c.x, c.y);
    else doc.lineTo(c.x, c.y);
  });
  doc.stroke().restore();

  // Data nodes + sparse x-axis labels
  const labelStep = Math.max(1, Math.ceil(coords.length / 6));
  coords.forEach((c, idx) => {
    doc
      .save()
      .circle(c.x, c.y, 2.6)
      .fillAndStroke('#ffffff', COLORS.accent)
      .restore();

    if (idx === 0 || idx === coords.length - 1 || idx % labelStep === 0) {
      doc
        .font(fontBold)
        .fontSize(7)
        .fillColor(COLORS.ink)
        .text(txt(`${Math.round(c.pt.accuracyScore)}%`), c.x - 15, Math.max(boxY + 4, c.y - 11), {
          width: 30,
          align: 'center',
          lineBreak: false,
        });

      doc
        .font(fontRegular)
        .fontSize(6.8)
        .fillColor(COLORS.subtle)
        .text(txt(formatShortDate(c.pt.attemptedAt).slice(5)), c.x - 18, plotBottom + 6, {
          width: 36,
          align: 'center',
          lineBreak: false,
        });
    }
  });

  doc.y = boxY + chartHeight + 8;
}

// ============================================================
// PUBLIC PDF GENERATORS
// ============================================================

export async function renderClassProgressReportPdf(
  report: ClassProgressReportDto,
  options?: PdfRenderOptions,
): Promise<Buffer> {
  const { ctx, finalize } = createPdfContext(
    `Class Learning Progress Report - ${report.classSummary.className}`,
    options,
  );

  const s = report.classSummary;
  drawDocumentHeader(ctx, {
    institutionName: report.institutionName,
    reportTitle: 'Class Learning Progress Report',
    subtitle: `${s.className}${s.classCode ? ` (${s.classCode})` : ''} — Teacher: ${s.teacherName}`,
    periodLabel: s.reportingPeriodLabel,
    generatedIso: report.generatedAt,
  });

  // A. Class Information and Summary
  drawSectionHeading(ctx, 'A', 'Class Information and Summary');
  drawKeyValueGrid(
    ctx,
    [
      { label: 'Class', value: `${s.className}${s.classCode ? ` (${s.classCode})` : ''}` },
      { label: 'Teacher', value: s.teacherName },
      { label: 'Reporting Period', value: s.reportingPeriodLabel },
      { label: 'Total Students', value: String(s.totalStudents) },
      {
        label: 'Students with Practice',
        value: `${s.studentsWithRecordedPractice} of ${s.totalStudents}`,
      },
      {
        label: 'Total Practice Attempts',
        value: `${s.totalPracticeAttempts} (${s.validAssessmentCount} AI-assessed)`,
      },
      {
        label: 'Class Assessed Accuracy',
        value: formatPct(s.averagePronunciationAccuracy, 'Not Enough Assessment Data'),
      },
      {
        label: 'Activities Completed',
        value: s.activityCompletionAvailable
          ? `${s.completedActivitiesTotal} / ${s.assignedActivitiesTotal} (${s.completionRatePct ?? 0}%)`
          : 'No assigned activities',
      },
      {
        label: 'Recorded Practice Time',
        value: formatDuration(s.practiceDurationSeconds, s.practiceDurationAvailable),
      },
    ],
    3,
  );

  // B. Class Pronunciation Overview
  drawSectionHeading(ctx, 'B', 'Class Pronunciation Overview by Sound Pattern');
  drawTable(
    ctx,
    [
      { header: 'Sound / Pattern', width: 175 },
      { header: 'Consistent', width: 58, align: 'center' },
      { header: 'Practising', width: 58, align: 'center' },
      { header: 'Needs Focus', width: 64, align: 'center' },
      { header: 'Not Assessed', width: 68, align: 'center' },
      { header: 'Class Avg', width: 84, align: 'right' },
    ],
    report.pronunciationOverview.map((row) => [
      { text: row.patternLabel, bold: true },
      { text: String(row.consistentCount) },
      { text: String(row.practisingCount) },
      { text: String(row.needsFocusCount) },
      { text: String(row.notYetAssessedCount) },
      { text: formatPct(row.classAverageAccuracy, 'Not Yet Assessed') },
    ]),
  );

  // C. Class Strengths and Improvement
  drawSectionHeading(ctx, 'C', 'Class Strengths and Improvement');
  drawBulletList(ctx, report.strengthsAndImprovements.progressHighlights);

  // D. Common Pronunciation Difficulties
  drawSectionHeading(ctx, 'D', 'Common Pronunciation Difficulties');
  if (report.commonDifficulties.length === 0) {
    drawParagraph(
      ctx,
      s.validAssessmentCount === 0
        ? 'Not Enough Assessment Data to identify shared pronunciation difficulties in this period.'
        : 'No common multi-student pronunciation difficulties were identified among valid assessed attempts.',
      true,
    );
  } else {
    drawTable(
      ctx,
      [
        { header: 'Sound or Pattern', width: 135 },
        { header: 'Affected', width: 58, align: 'center' },
        { header: 'Assessed Avg', width: 72, align: 'center' },
        { header: 'Relevant Target Words', width: 120 },
        { header: 'Observation', width: 122 },
      ],
      report.commonDifficulties.map((d) => [
        { text: d.soundOrPattern, bold: true },
        { text: `${d.affectedStudentCount}` },
        { text: `${d.averageAccuracy}%` },
        { text: d.targetWords.join(', ') || '-' },
        { text: d.difficultyNote },
      ]),
    );
  }

  // E. Students Requiring Additional Attention (never ranked)
  drawSectionHeading(ctx, 'E', 'Students Requiring Additional Attention (Alphabetical)');
  if (report.studentsRequiringAttention.length === 0) {
    drawParagraph(
      ctx,
      'No students are currently flagged for additional pronunciation intervention in this reporting period.',
      true,
    );
  } else {
    drawTable(
      ctx,
      [
        { header: 'Student Name', width: 115 },
        { header: 'Area Requiring Attention', width: 125 },
        { header: 'Current Status', width: 92, align: 'center' },
        { header: 'Suggested Area of Focus', width: 175 },
      ],
      report.studentsRequiringAttention.map((stu) => [
        { text: `${stu.studentName} (${stu.studentCode})`, bold: true },
        { text: stu.areaRequiringAttention },
        { text: stu.currentStatus, statusBadge: stu.currentStatus },
        {
          text: stu.practiceContextNote
            ? `${stu.suggestedFocus} (${stu.practiceContextNote})`
            : stu.suggestedFocus,
        },
      ]),
    );
  }

  // F. Teaching Recommendations and Next Steps
  drawSectionHeading(ctx, 'F', 'Teaching Recommendations and Next Steps');
  drawTable(
    ctx,
    [
      { header: 'Priority Area', width: 115 },
      { header: 'Recommended Teaching Action & Objective', width: 245 },
      { header: 'Matched Platform Activity', width: 147 },
    ],
    report.teachingRecommendations.items.map((item) => [
      { text: item.priorityArea, bold: true },
      {
        text: `${item.recommendation}\nObjective: ${item.suggestedObjective}${
          item.suggestedTargetWords.length > 0
            ? `\nWords: ${item.suggestedTargetWords.join(', ')}`
            : ''
        }`,
      },
      {
        text: item.recommendedActivity
          ? `${item.recommendedActivity.title} (${item.recommendedActivity.activityType})`
          : 'Select or create activity in Learning Content',
      },
    ]),
  );

  if (report.teachingRecommendations.existingClassPlanGoals.length > 0) {
    drawParagraph(
      ctx,
      `Active Class Lesson Plan Goals: ${report.teachingRecommendations.existingClassPlanGoals.join(' | ')}`,
      true,
    );
  }

  drawRemarksBox(ctx, 'Teacher Remarks', report.teachingRecommendations.teacherRemarks);
  drawRemarksBox(
    ctx,
    'Planned Teaching Actions',
    report.teachingRecommendations.plannedActions,
  );

  return finalize(
    `SpeakSteps Class Learning Progress Report — ${s.className} (${s.reportingPeriodLabel})`,
  );
}

export async function renderIndividualStudentReportPdf(
  report: IndividualStudentReportDto,
  options?: PdfRenderOptions,
): Promise<Buffer> {
  const s = report.studentSummary;
  const { ctx, finalize } = createPdfContext(
    `Individual Student Learning Progress Report - ${s.studentName}`,
    options,
  );

  drawDocumentHeader(ctx, {
    institutionName: report.institutionName,
    reportTitle: 'Individual Student Learning Progress Report',
    subtitle: `${s.studentName} (${s.studentCode}) — Class: ${s.className}`,
    periodLabel: s.reportingPeriodLabel,
    generatedIso: report.generatedAt,
  });

  // A. Student Information and Summary
  drawSectionHeading(ctx, 'A', 'Student Information and Summary');
  drawKeyValueGrid(
    ctx,
    [
      { label: 'Student Name', value: `${s.studentName} (${s.studentCode})` },
      { label: 'Class', value: `${s.className}${s.classCode ? ` (${s.classCode})` : ''}` },
      { label: 'Learning Level', value: s.learningLevel || 'Not specified' },
      { label: 'Reporting Period', value: s.reportingPeriodLabel },
      {
        label: 'Practice Attempts',
        value: `${s.totalPracticeAttempts} (${s.validAssessmentCount} AI-assessed)`,
      },
      {
        label: 'Completed Activities',
        value: `${s.completedActivities} of ${s.assignedActivities} assigned`,
      },
      { label: 'Active Practice Days', value: `${s.activePracticeDays} day(s)` },
      { label: 'Overall Pronunciation Status', value: s.overallStatus },
      {
        label: 'Overall Assessed Accuracy',
        value: formatPct(s.overallAccuracy, 'Not Yet Assessed'),
      },
      {
        label: 'Recorded Practice Time',
        value: formatDuration(s.practiceDurationSeconds, s.practiceDurationAvailable),
      },
    ],
    3,
  );
  drawParagraph(ctx, s.developmentSummary);
  if (s.existingLearningGoals.length > 0) {
    drawParagraph(
      ctx,
      `Assigned Learning Goals: ${s.existingLearningGoals.join(' | ')}`,
      true,
    );
  }

  // B. Pronunciation Skill Analysis
  drawSectionHeading(ctx, 'B', 'Pronunciation Skill Analysis');
  const combinedSkills = [
    ...report.skillAnalysis.patternGroups,
    ...report.skillAnalysis.phonemeSkills,
  ];
  if (combinedSkills.length === 0) {
    drawParagraph(ctx, 'Not Yet Assessed — no target sounds or patterns recorded in this period.', true);
  } else {
    drawTable(
      ctx,
      [
        { header: 'Target Sound / Pattern', width: 135 },
        { header: 'Current Status', width: 92, align: 'center' },
        { header: 'Current Avg', width: 64, align: 'center' },
        { header: 'Previous Avg', width: 66, align: 'center' },
        { header: 'Recent Trend', width: 82 },
        { header: 'Target Words', width: 68 },
      ],
      combinedSkills.map((sk) => [
        { text: sk.soundOrPattern, bold: true },
        { text: sk.currentStatus, statusBadge: sk.currentStatus },
        { text: formatPct(sk.currentAccuracy, 'Not Assessed') },
        { text: formatPct(sk.previousAccuracy, '-') },
        { text: sk.trend },
        { text: sk.targetWords.slice(0, 3).join(', ') || '-' },
      ]),
    );
  }

  // C. Word-Level Examples
  drawSectionHeading(ctx, 'C', 'Word-Level Pronunciation Examples');
  if (report.wordExamples.length === 0) {
    drawParagraph(ctx, 'No word-level practice attempts were recorded in this reporting period.', true);
  } else {
    drawTable(
      ctx,
      [
        { header: 'Target Word', width: 85 },
        { header: 'Target Sound', width: 78 },
        { header: 'Status', width: 92, align: 'center' },
        { header: 'Latest / Best', width: 78, align: 'center' },
        { header: 'Observation', width: 174 },
      ],
      report.wordExamples.map((w) => [
        { text: w.targetWord, bold: true },
        { text: w.targetSoundOrPhoneme },
        { text: w.status, statusBadge: w.status },
        {
          text:
            w.validAssessmentCount > 0
              ? `${formatPct(w.latestAccuracy)} / ${formatPct(w.bestAccuracy)}`
              : 'Not Yet Assessed',
        },
        { text: w.observation },
      ]),
    );
  }

  // D. Word Position and Pronunciation Context
  const hasPos = report.positionAndContext.wordPositions.length > 0;
  const hasCtx = report.positionAndContext.pronunciationContexts.length > 0;
  if (hasPos || hasCtx) {
    drawSectionHeading(ctx, 'D', 'Word Position and Pronunciation Context');
    const posCtxRows = [
      ...report.positionAndContext.wordPositions.map((r) => ({ ...r, group: 'Word Position' })),
      ...report.positionAndContext.pronunciationContexts.map((r) => ({
        ...r,
        group: 'Context',
      })),
    ];
    drawTable(
      ctx,
      [
        { header: 'Dimension', width: 88 },
        { header: 'Category', width: 120 },
        { header: 'Status', width: 92, align: 'center' },
        { header: 'Assessed Avg', width: 78, align: 'center' },
        { header: 'Examples', width: 129 },
      ],
      posCtxRows.map((r) => [
        { text: r.group },
        { text: r.label, bold: true },
        { text: r.status, statusBadge: r.status },
        { text: formatPct(r.averageAccuracy, 'Not Yet Assessed') },
        { text: r.exampleTargets.join(', ') || '-' },
      ]),
    );
  }

  // E. Pronunciation Improvement Trend
  drawSectionHeading(ctx, 'E', 'Pronunciation Improvement Trend (Self-Comparison)');
  drawVectorTrendChart(ctx, report.improvementTrend.points);

  const trendNotes: string[] = [];
  if (report.improvementTrend.improvingPatterns.length > 0) {
    trendNotes.push(`Improving patterns: ${report.improvementTrend.improvingPatterns.join(', ')}`);
  }
  if (report.improvementTrend.consistentPatterns.length > 0) {
    trendNotes.push(`Consistent patterns: ${report.improvementTrend.consistentPatterns.join(', ')}`);
  }
  if (report.improvementTrend.limitedImprovementAreas.length > 0) {
    trendNotes.push(
      `Areas needing continued support: ${report.improvementTrend.limitedImprovementAreas.join(', ')}`,
    );
  }
  if (report.improvementTrend.insufficientDataAreas.length > 0) {
    trendNotes.push(
      `Insufficient assessment data (< 2 valid scores): ${report.improvementTrend.insufficientDataAreas.join(', ')}`,
    );
  }
  if (trendNotes.length > 0) {
    drawBulletList(ctx, trendNotes);
  }

  // F. Recommended Next Learning Steps
  drawSectionHeading(ctx, 'F', 'Recommended Next Learning Steps');
  drawTable(
    ctx,
    [
      { header: 'Priority Sound / Pattern', width: 112 },
      { header: 'Reason & Suggested Target Words', width: 155 },
      { header: 'Recommended Activity & Learning Goal', width: 240 },
    ],
    report.recommendedNextSteps.map((step) => [
      { text: step.prioritySoundOrPattern, bold: true },
      {
        text: `${step.reason}${
          step.suggestedTargetWords.length > 0
            ? `\nTarget words: ${step.suggestedTargetWords.join(', ')}`
            : ''
        }`,
      },
      {
        text: `${
          step.recommendedActivity
            ? `Activity: ${step.recommendedActivity.title} (${step.recommendedActivity.activityType})\n`
            : ''
        }Objective: ${step.suggestedLearningObjective}\nProgress Indicator: ${step.expectedProgressIndicator}`,
      },
    ]),
  );

  // G. Teacher Remarks
  drawSectionHeading(ctx, 'G', 'Teacher Remarks and Follow-Up Observations');
  drawRemarksBox(ctx, 'Teacher Observations & Notes', report.teacherRemarks.remarks);

  return finalize(
    `SpeakSteps Individual Student Progress Report — ${s.studentName} (${s.reportingPeriodLabel})`,
  );
}
