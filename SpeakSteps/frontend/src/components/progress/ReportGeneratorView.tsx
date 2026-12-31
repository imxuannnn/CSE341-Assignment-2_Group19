import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardPlus,
  Download,
  FileText,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Save,
  Volume2,
} from 'lucide-react';
import { lessonApi } from '../../lesson/lessonApi.ts';
import {
  downloadClassProgressReportPdf,
  downloadIndividualStudentReportPdf,
  fetchAuthorizedReportClasses,
  fetchClassProgressReport,
  fetchIndividualStudentReport,
  formatDurationSeconds,
  saveStudentTeacherRemarks,
  type AccuracyTrendPointDto,
  type AuthorizedStudentListItem,
  type ClassProgressReportDto,
  type DateRangePreset,
  type DateRangeQuery,
  type IndividualStudentReportDto,
  type RecommendedActivityRefDto,
  type ReportCapabilitiesDto,
  type ReportClassOptionDto,
  type ReportPronunciationStatus,
} from '../../lib/progressApi.ts';
import { DATE_RANGE_OPTIONS } from './ProgressDetailHeader.tsx';

export type ReportKind = 'class' | 'individual';

interface ReportGeneratorViewProps {
  token: string;
  students: AuthorizedStudentListItem[];
  initialReportType: ReportKind;
  initialClassId: string | null;
  initialStudentId: string | null;
  initialRangePreset: DateRangePreset;
  initialCustomStartDate: string;
  initialCustomEndDate: string;
  onBackToDashboard: () => void;
}

function ReportStatusBadge({ status }: { status: ReportPronunciationStatus }) {
  const styles: Record<ReportPronunciationStatus, string> = {
    Consistent: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Practising: 'bg-blue-50 text-blue-800 border-blue-200',
    'Needs Focus': 'bg-amber-50 text-amber-900 border-amber-200',
    'Not Yet Assessed': 'bg-slate-100 text-slate-600 border-slate-200',
  };
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold leading-tight whitespace-nowrap ${styles[status]}`}
    >
      {status}
    </span>
  );
}

function formatScoreOrUnassessed(score: number | null, fallback = 'Not Yet Assessed'): string {
  if (score === null || !Number.isFinite(score)) return fallback;
  return `${score}%`;
}

function formatReportDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Screen-only authenticated audio button for Word-Level Examples (Section 4C & Section 5).
 * Automatically hides itself if the audio URL cannot be accessed so broken playback controls never appear.
 */
function InlineReportAudioButton({
  audioUrl,
  token,
  label,
}: {
  audioUrl: string | null;
  token: string;
  label: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    setPlaying(false);
    setUnavailable(false);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [audioUrl]);

  if (!audioUrl || unavailable) {
    return null;
  }

  const handleToggle = async () => {
    if (playing && audioRef.current) {
      audioRef.current.pause();
      setPlaying(false);
      return;
    }

    try {
      setLoading(true);
      let src = audioUrl;
      if (audioUrl.startsWith('/api/')) {
        if (!blobUrlRef.current) {
          const res = await fetch(audioUrl, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          if (!res.ok) {
            setUnavailable(true);
            return;
          }
          const blob = await res.blob();
          if (blob.size === 0) {
            setUnavailable(true);
            return;
          }
          blobUrlRef.current = URL.createObjectURL(blob);
        }
        src = blobUrlRef.current;
      }

      const audio = new Audio(src);
      audioRef.current = audio;
      audio.onended = () => setPlaying(false);
      audio.onerror = () => {
        setPlaying(false);
        setUnavailable(true);
      };
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={loading}
      className="no-print inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
    >
      {playing ? (
        <Pause className="w-3 h-3 text-slate-800" aria-hidden="true" />
      ) : label.toLowerCase().includes('model') ? (
        <Volume2 className="w-3 h-3 text-slate-700" aria-hidden="true" />
      ) : (
        <Play className="w-3 h-3 text-slate-700" aria-hidden="true" />
      )}
      <span>{loading ? 'Loading...' : playing ? 'Stop' : label}</span>
    </button>
  );
}

/**
 * Minimal printable SVG trend line chart for Individual Report Section E.
 * Compares the child strictly against their own previous valid AI assessments.
 */
function ReportTrendChart({ points }: { points: AccuracyTrendPointDto[] }) {
  if (points.length < 2) {
    return (
      <div className="border border-slate-200 rounded p-4 bg-slate-50/70 text-center text-xs text-slate-600">
        {points.length === 1
          ? `Only 1 valid AI-assessed attempt recorded (${points[0]!.targetWord}: ${points[0]!.accuracyScore}%). At least 2 valid AI assessments are needed to display an improvement trend.`
          : 'Not Enough Assessment Data to plot a pronunciation improvement trend for the selected period.'}
      </div>
    );
  }

  const displayed = points.length > 20 ? points.slice(points.length - 20) : points;
  const width = 640;
  const height = 165;
  const padLeft = 44;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const coords = displayed.map((pt, idx) => {
    const x =
      displayed.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (displayed.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, pt.accuracyScore));
    const y = padTop + (1 - clamped / 100) * plotH;
    return { x, y, pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const step = Math.max(1, Math.ceil(coords.length / 6));

  return (
    <div className="border border-slate-200 rounded p-3 bg-white report-avoid-break">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="Student pronunciation accuracy trend over reporting period"
      >
        {[0, 50, 80, 100].map((tick) => {
          const y = padTop + (1 - tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={tick === 80 ? '#93c5fd' : '#e2e8f0'}
                strokeDasharray={tick === 80 ? '4 3' : undefined}
                strokeWidth={tick === 80 ? 1 : 0.8}
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-sans"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        <polyline
          fill="none"
          stroke="#1e3a8a"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polyline}
        />

        {coords.map((c, idx) => {
          const showLabel = idx === 0 || idx === coords.length - 1 || idx % step === 0;
          const shortDate = c.pt.attemptedAt.slice(5, 10);
          return (
            <g key={c.pt.attemptId}>
              <circle
                cx={c.x}
                cy={c.y}
                r={3.5}
                fill="#ffffff"
                stroke="#1e3a8a"
                strokeWidth={2}
              />
              {showLabel ? (
                <>
                  <text
                    x={c.x}
                    y={Math.max(11, c.y - 7)}
                    textAnchor="middle"
                    className="fill-slate-800 text-[10px] font-semibold font-sans"
                  >
                    {Math.round(c.pt.accuracyScore)}%
                  </text>
                  <text
                    x={c.x}
                    y={height - 8}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9.5px] font-sans"
                  >
                    {shortDate}
                  </text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ReportGeneratorView({
  token,
  students,
  initialReportType,
  initialClassId,
  initialStudentId,
  initialRangePreset,
  initialCustomStartDate,
  initialCustomEndDate,
  onBackToDashboard,
}: ReportGeneratorViewProps) {
  const [reportType, setReportType] = useState<ReportKind>(initialReportType);
  const [classOptions, setClassOptions] = useState<ReportClassOptionDto[]>([]);
  const [capabilities, setCapabilities] = useState<ReportCapabilitiesDto>({
    lessonPlansAvailable: false,
    lessonActivitiesAvailable: false,
  });

  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId || '');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    initialStudentId || students[0]?.id || '',
  );

  const [rangePreset, setRangePreset] = useState<DateRangePreset>(initialRangePreset);
  const [customStartDate, setCustomStartDate] = useState<string>(initialCustomStartDate);
  const [customEndDate, setCustomEndDate] = useState<string>(initialCustomEndDate);

  const [classReport, setClassReport] = useState<ClassProgressReportDto | null>(null);
  const [studentReport, setStudentReport] = useState<IndividualStudentReportDto | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const [teacherRemarks, setTeacherRemarks] = useState('');
  const [plannedActions, setPlannedActions] = useState('');

  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaveNotice, setNotesSaveNotice] = useState<string | null>(null);

  const [assigningItemId, setAssigningItemId] = useState<string | null>(null);
  const [assignmentNotices, setAssignmentNotices] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});

  // Derive fallback classes from student directory while /reports/classes loads
  const derivedClasses = useMemo<ReportClassOptionDto[]>(() => {
    if (classOptions.length > 0) return classOptions;
    const byId = new Map<string, ReportClassOptionDto>();
    for (const stu of students) {
      if (!stu.classId) continue;
      const existing = byId.get(stu.classId);
      if (existing) {
        existing.studentCount += 1;
      } else {
        byId.set(stu.classId, {
          classId: stu.classId,
          classCode: stu.classCode,
          name: stu.className,
          teacherName: stu.teacherName,
          studentCount: 1,
        });
      }
    }
    return Array.from(byId.values());
  }, [classOptions, students]);

  useEffect(() => {
    let cancelled = false;
    fetchAuthorizedReportClasses(token)
      .then((res) => {
        if (cancelled) return;
        setClassOptions(res.classes);
        setCapabilities(res.capabilities);
        setSelectedClassId((prev) => {
          if (prev && res.classes.some((c) => c.classId === prev)) return prev;
          return res.classes[0]?.classId ?? prev;
        });
      })
      .catch(() => {
        // Fallback to derivedClasses from authorised students list
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!selectedClassId && derivedClasses.length > 0) {
      setSelectedClassId(derivedClasses[0]!.classId);
    }
  }, [derivedClasses, selectedClassId]);

  const customRangeError = useMemo(() => {
    if (rangePreset !== 'custom') return null;
    if (customStartDate && customEndDate && customStartDate > customEndDate) {
      return 'Start date cannot be after end date.';
    }
    return null;
  }, [customEndDate, customStartDate, rangePreset]);

  const dateQuery = useMemo<DateRangeQuery>(
    () => ({
      range: rangePreset,
      startDate: rangePreset === 'custom' && customStartDate ? customStartDate : undefined,
      endDate: rangePreset === 'custom' && customEndDate ? customEndDate : undefined,
    }),
    [customEndDate, customStartDate, rangePreset],
  );

  const handleGenerateReport = useCallback(async () => {
    if (customRangeError) return;
    setLoadingReport(true);
    setReportError(null);
    setPdfError(null);
    setNotesSaveNotice(null);
    setAssignmentNotices({});

    try {
      if (reportType === 'class') {
        if (!selectedClassId) {
          setReportError('Please select an authorised class to generate a report.');
          return;
        }
        const rep = await fetchClassProgressReport(selectedClassId, dateQuery, token);
        setClassReport(rep);
        setCapabilities(rep.capabilities);
        setTeacherRemarks(rep.teachingRecommendations.teacherRemarks || '');
        setPlannedActions(rep.teachingRecommendations.plannedActions || '');
      } else {
        if (!selectedStudentId) {
          setReportError('Please select an authorised student to generate a report.');
          return;
        }
        const rep = await fetchIndividualStudentReport(selectedStudentId, dateQuery, token);
        setStudentReport(rep);
        setCapabilities(rep.capabilities);
        setTeacherRemarks(rep.teacherRemarks.remarks || '');
      }
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Unable to generate report right now.',
      );
    } finally {
      setLoadingReport(false);
    }
  }, [customRangeError, dateQuery, reportType, selectedClassId, selectedStudentId, token]);

  // Auto-generate initial report when selection is ready
  const initialGeneratedRef = useRef(false);
  useEffect(() => {
    if (initialGeneratedRef.current) return;
    if (reportType === 'class' && !selectedClassId) return;
    if (reportType === 'individual' && !selectedStudentId) return;
    initialGeneratedRef.current = true;
    void handleGenerateReport();
  }, [handleGenerateReport, reportType, selectedClassId, selectedStudentId]);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const result =
        reportType === 'class' && classReport
          ? await downloadClassProgressReportPdf(
              classReport.classSummary.classId,
              {
                ...dateQuery,
                teacherRemarks,
                plannedActions,
              },
              token,
            )
          : reportType === 'individual' && studentReport
            ? await downloadIndividualStudentReportPdf(
                studentReport.studentSummary.studentUuid,
                {
                  ...dateQuery,
                  teacherRemarks,
                },
                token,
              )
            : null;

      if (!result) return;

      const blobUrl = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Unable to download PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleSaveStudentNotes = async () => {
    if (!studentReport) return;
    setSavingNotes(true);
    setNotesSaveNotice(null);
    try {
      await saveStudentTeacherRemarks(
        studentReport.studentSummary.studentUuid,
        teacherRemarks,
        token,
      );
      setNotesSaveNotice('Saved to student profile.');
    } catch (err) {
      setNotesSaveNotice(
        err instanceof Error ? err.message : 'Could not save notes right now.',
      );
    } finally {
      setSavingNotes(false);
    }
  };

  /**
   * Integrate recommended next steps with existing Lesson Planning module (Section 3F, 4F & Refinement #3).
   * Degrades cleanly with a friendly inline notice if lesson_plans / lesson_activities are not yet pushed.
   */
  const handleAssignRecommendationViaLessonPlan = async (params: {
    itemId: string;
    priorityArea: string;
    objective: string;
    activity: RecommendedActivityRefDto | null;
    target: { studentId?: string; classId?: string };
  }) => {
    if (!capabilities.lessonPlansAvailable) {
      setAssignmentNotices((prev) => ({
        ...prev,
        [params.itemId]: {
          ok: false,
          message:
            'Lesson Plans database tables are not yet initialized in this environment. You can still assign the recommended activity directly under Learning Activities.',
        },
      }));
      return;
    }

    setAssigningItemId(params.itemId);
    try {
      const canLinkCatalogActivity =
        params.activity?.source === 'lesson_activity' &&
        capabilities.lessonActivitiesAvailable;

      const plan = await lessonApi.create(token, {
        title: `Follow-up: ${params.priorityArea}`.slice(0, 110),
        description: params.activity
          ? `Report-based pronunciation follow-up using "${params.activity.title}".`
          : `Report-based pronunciation follow-up for ${params.priorityArea}.`,
        goals: params.objective,
        activityIds: canLinkCatalogActivity && params.activity ? [params.activity.id] : [],
      });

      await lessonApi.assign(token, plan.id, params.target);

      setAssignmentNotices((prev) => ({
        ...prev,
        [params.itemId]: {
          ok: true,
          message: `Created & assigned Lesson Plan "${plan.title}".`,
        },
      }));
    } catch (err) {
      setAssignmentNotices((prev) => ({
        ...prev,
        [params.itemId]: {
          ok: false,
          message:
            err instanceof Error && err.message
              ? `Could not create Lesson Plan automatically (${err.message}). Use Learning Activities or Lesson Plans to assign manually.`
              : 'Lesson Planning tables are not yet available in the database. Please assign the activity manually.',
        },
      }));
    } finally {
      setAssigningItemId(null);
    }
  };

  const activeReportReady =
    (reportType === 'class' && classReport !== null) ||
    (reportType === 'individual' && studentReport !== null);

  return (
    <div className="flex flex-col gap-6">
      {/* Screen-Only Report Controls Toolbar */}
      <section
        aria-label="Report generator controls"
        className="no-print bg-surface-container-lowest border border-outline-variant rounded-3xl p-5 shadow-sm flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-outline-variant/60">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Interactive Dashboard</span>
            </button>
            <div>
              <h2 className="font-headline font-bold text-lg text-on-surface">
                Printable Learning Progress Reports
              </h2>
              <p className="font-body text-xs text-on-surface-variant">
                Select report type, target class or student, and reporting period, then preview, print, or export as A4 PDF.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleGenerateReport()}
              disabled={loadingReport || Boolean(customRangeError)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{loadingReport ? 'Generating...' : 'Generate Report'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={!activeReportReady || loadingReport || downloadingPdf}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{downloadingPdf ? 'Exporting PDF...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!activeReportReady || loadingReport}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-surface-container-high text-on-surface font-headline font-bold text-xs hover:bg-surface-container-highest disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Report</span>
            </button>
          </div>
        </div>

        {/* Report Type & Target Selector */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="font-body text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Report Type
            </span>
            <div className="inline-flex rounded-2xl bg-surface-container-low p-1 border border-outline-variant/60">
              <button
                type="button"
                onClick={() => setReportType('class')}
                className={`flex-1 min-h-[38px] px-3 rounded-xl font-headline font-bold text-xs transition-colors cursor-pointer ${
                  reportType === 'class'
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Class Progress Report
              </button>
              <button
                type="button"
                onClick={() => setReportType('individual')}
                className={`flex-1 min-h-[38px] px-3 rounded-xl font-headline font-bold text-xs transition-colors cursor-pointer ${
                  reportType === 'individual'
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Individual Student Report
              </button>
            </div>
          </div>

          {reportType === 'class' ? (
            <label className="flex flex-col gap-1.5">
              <span className="font-body text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Class
              </span>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="min-h-[46px] px-3.5 rounded-2xl border border-outline-variant bg-surface-container-lowest text-sm font-semibold text-on-surface focus:border-primary focus:outline-none"
              >
                {derivedClasses.length === 0 ? (
                  <option value="">No authorised classes available</option>
                ) : (
                  derivedClasses.map((cls) => (
                    <option key={cls.classId} value={cls.classId}>
                      {cls.name} {cls.classCode ? `(${cls.classCode})` : ''} — {cls.studentCount}{' '}
                      {cls.studentCount === 1 ? 'student' : 'students'}
                    </option>
                  ))
                )}
              </select>
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="font-body text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Student
              </span>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="min-h-[46px] px-3.5 rounded-2xl border border-outline-variant bg-surface-container-lowest text-sm font-semibold text-on-surface focus:border-primary focus:outline-none"
              >
                {students.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.name} ({stu.studentId}) — {stu.className}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Reporting Period Selector */}
        <div className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-body font-semibold text-xs text-on-surface-variant mr-1">
              <Calendar className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>Reporting Period:</span>
            </span>
            {DATE_RANGE_OPTIONS.map((opt) => {
              const active = rangePreset === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRangePreset(opt.value)}
                  className={`min-h-[34px] px-3 rounded-full font-headline font-bold text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <span className="font-body text-xs text-on-surface-variant">
            Click <strong>Generate Report</strong> after changing selection or period.
          </span>
        </div>

        {rangePreset === 'custom' ? (
          <div className="pt-2.5 border-t border-outline-variant/60 flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                Start Date
              </span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                End Date
              </span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
              />
            </label>
            {customRangeError ? (
              <p role="alert" className="font-body text-xs text-error font-semibold">
                {customRangeError}
              </p>
            ) : null}
          </div>
        ) : null}

        {reportError || pdfError ? (
          <div
            role="alert"
            className="rounded-2xl bg-error-container/70 px-4 py-3 flex items-center gap-2.5 text-xs text-on-error-container font-semibold"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{reportError || pdfError}</span>
          </div>
        ) : null}
      </section>

      {/* Loading Indicator */}
      {loadingReport ? (
        <div
          role="status"
          className="no-print bg-white border border-slate-200 rounded-xl p-12 text-center shadow-sm flex flex-col items-center gap-3 max-w-[210mm] w-full mx-auto"
        >
          <RefreshCw className="w-6 h-6 text-slate-700 animate-spin" aria-hidden="true" />
          <p className="font-headline font-bold text-sm text-slate-800">
            Compiling verified pronunciation assessment records...
          </p>
        </div>
      ) : null}

      {/* ============================================================
          CLASS LEARNING PROGRESS REPORT DOCUMENT (WHITE A4 SHEET)
         ============================================================ */}
      {!loadingReport && reportType === 'class' && classReport ? (
        <article
          aria-label="Class Learning Progress Report Preview"
          className="report-print-sheet bg-white text-slate-900 border border-slate-300 shadow-sm rounded-md max-w-[210mm] w-full mx-auto p-6 sm:p-10 flex flex-col gap-6 font-body"
        >
          {/* Document Title Header */}
          <header className="border-b-2 border-blue-900 pb-4 flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
              {classReport.institutionName}
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="font-headline font-extrabold text-2xl text-slate-900">
                Class Learning Progress Report
              </h1>
              <span className="text-xs text-slate-500">
                Generated: {formatReportDate(classReport.generatedAt)}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Class: <strong>{classReport.classSummary.className}</strong>
              {classReport.classSummary.classCode
                ? ` (${classReport.classSummary.classCode})`
                : ''}{' '}
              &nbsp;|&nbsp; Teacher: <strong>{classReport.classSummary.teacherName}</strong>{' '}
              &nbsp;|&nbsp; Reporting Period:{' '}
              <strong>{classReport.classSummary.reportingPeriodLabel}</strong>
            </p>
          </header>

          {/* Section A: Class Information and Summary */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              A. Class Information and Summary
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 bg-slate-50 border border-slate-200 rounded p-3.5 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">Class Name</span>
                <strong className="text-slate-900">
                  {classReport.classSummary.className}{' '}
                  {classReport.classSummary.classCode
                    ? `(${classReport.classSummary.classCode})`
                    : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Teacher Name</span>
                <strong className="text-slate-900">
                  {classReport.classSummary.teacherName}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Reporting Period</span>
                <strong className="text-slate-900">
                  {classReport.classSummary.reportingPeriodLabel}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Number of Students</span>
                <strong className="text-slate-900">
                  {classReport.classSummary.totalStudents}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Students with Recorded Practice
                </span>
                <strong className="text-slate-900">
                  {classReport.classSummary.studentsWithRecordedPractice} of{' '}
                  {classReport.classSummary.totalStudents}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Total Practice Attempts
                </span>
                <strong className="text-slate-900">
                  {classReport.classSummary.totalPracticeAttempts} (
                  {classReport.classSummary.validAssessmentCount} valid AI-assessed)
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Activities Completed</span>
                <strong className="text-slate-900">
                  {classReport.classSummary.activityCompletionAvailable
                    ? `${classReport.classSummary.completedActivitiesTotal} of ${classReport.classSummary.assignedActivitiesTotal} assigned (${classReport.classSummary.completionRatePct ?? 0}%)`
                    : 'No assigned activities'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Class Assessed Accuracy
                </span>
                <strong className="text-slate-900">
                  {formatScoreOrUnassessed(
                    classReport.classSummary.averagePronunciationAccuracy,
                    'Not Enough Assessment Data',
                  )}
                </strong>
              </div>
              {classReport.classSummary.practiceDurationAvailable ? (
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    Recorded Audio Practice Time
                  </span>
                  <strong className="text-slate-900">
                    {formatDurationSeconds(classReport.classSummary.practiceDurationSeconds)}
                  </strong>
                </div>
              ) : null}
            </div>
          </section>

          {/* Section B: Class Pronunciation Overview */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              B. Class Pronunciation Overview
            </h2>
            <p className="text-xs text-slate-600">
              Number of students in each pronunciation status category based strictly on valid AI-assessed pronunciation attempts.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Sound / Pattern Category
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Consistent
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Practising
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Needs Focus
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Not Yet Assessed
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right font-semibold">
                      Assessed Avg
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {classReport.pronunciationOverview.map((row) => (
                    <tr key={row.patternKey} className="border-b border-slate-200">
                      <td className="border border-slate-300 px-2.5 py-2">
                        <strong className="text-slate-900 block">{row.patternLabel}</strong>
                        {row.sampleTargetWords.length > 0 ? (
                          <span className="text-[11px] text-slate-500">
                            e.g. {row.sampleTargetWords.slice(0, 4).join(', ')}
                          </span>
                        ) : null}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {row.consistentCount}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {row.practisingCount}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {row.needsFocusCount}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums text-slate-500">
                        {row.notYetAssessedCount}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold tabular-nums">
                        {formatScoreOrUnassessed(row.classAverageAccuracy)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section C: Class Strengths and Improvement */}
          <section className="flex flex-col gap-2 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              C. Class Strengths and Improvement
            </h2>
            <ul className="list-disc pl-5 text-xs text-slate-800 space-y-1">
              {classReport.strengthsAndImprovements.progressHighlights.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </section>

          {/* Section D: Common Pronunciation Difficulties */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              D. Common Pronunciation Difficulties
            </h2>
            {classReport.commonDifficulties.length === 0 ? (
              <p className="text-xs text-slate-600 italic">
                {classReport.classSummary.validAssessmentCount === 0
                  ? 'Not Enough Assessment Data to determine common pronunciation difficulties for this period.'
                  : 'No shared multi-student pronunciation difficulties were detected among valid AI assessments.'}
              </p>
            ) : (
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Sound / Pattern
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Affected Students
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Assessed Avg
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Relevant Target Words
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Difficulty Area Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {classReport.commonDifficulties.map((diff) => (
                    <tr key={diff.soundOrPattern}>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900">
                        {diff.soundOrPattern}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {diff.affectedStudentCount}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {diff.averageAccuracy}%
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2">
                        {diff.targetWords.join(', ') || '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                        {diff.difficultyNote}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Section E: Students Requiring Additional Attention */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              E. Students Requiring Additional Attention
            </h2>
            <p className="text-[11px] text-slate-500">
              Listed alphabetically (students are not ranked against each other).
            </p>
            {classReport.studentsRequiringAttention.length === 0 ? (
              <p className="text-xs text-slate-600 italic">
                No students currently require additional pronunciation intervention based on recorded assessments in this period.
              </p>
            ) : (
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Student Name
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Area Requiring Attention
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Current Status
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Suggested Area of Focus
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {classReport.studentsRequiringAttention.map((stu) => (
                    <tr key={stu.studentUuid}>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900">
                        {stu.studentName}{' '}
                        <span className="font-mono text-[11px] font-normal text-slate-500">
                          ({stu.studentCode})
                        </span>
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2">
                        {stu.areaRequiringAttention}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center">
                        <ReportStatusBadge status={stu.currentStatus} />
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                        <span>{stu.suggestedFocus}</span>
                        {stu.practiceContextNote ? (
                          <span className="block text-[11px] text-slate-500 mt-0.5">
                            Note: {stu.practiceContextNote}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Section F: Teaching Recommendations and Next Steps */}
          <section className="flex flex-col gap-3 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              F. Teaching Recommendations and Next Steps
            </h2>
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Priority Area
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Recommendation &amp; Learning Objective
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Matched Learning Activity
                  </th>
                </tr>
              </thead>
              <tbody>
                {classReport.teachingRecommendations.items.map((item) => {
                  const notice = assignmentNotices[item.id];
                  return (
                    <tr key={item.id}>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900 align-top">
                        {item.priorityArea}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 align-top space-y-1">
                        <p className="text-slate-900 font-medium">{item.recommendation}</p>
                        <p className="text-slate-600">
                          <strong>Objective:</strong> {item.suggestedObjective}
                        </p>
                        {item.suggestedTargetWords.length > 0 ? (
                          <p className="text-slate-600">
                            <strong>Target Words:</strong> {item.suggestedTargetWords.join(', ')}
                          </p>
                        ) : null}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 align-top">
                        {item.recommendedActivity ? (
                          <div className="flex flex-col gap-1.5">
                            <span className="font-semibold text-slate-900">
                              {item.recommendedActivity.title}{' '}
                              <span className="text-[11px] font-normal text-slate-500">
                                ({item.recommendedActivity.activityType})
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={assigningItemId === item.id}
                              onClick={() =>
                                void handleAssignRecommendationViaLessonPlan({
                                  itemId: item.id,
                                  priorityArea: item.priorityArea,
                                  objective: item.suggestedObjective,
                                  activity: item.recommendedActivity,
                                  target: { classId: classReport.classSummary.classId },
                                })
                              }
                              className="no-print self-start inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-300 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-900 cursor-pointer disabled:opacity-50"
                            >
                              <ClipboardPlus className="w-3 h-3" aria-hidden="true" />
                              <span>
                                {assigningItemId === item.id
                                  ? 'Assigning...'
                                  : 'Assign to Class via Lesson Plan'}
                              </span>
                            </button>
                            {notice ? (
                              <p
                                className={`no-print text-[11px] ${
                                  notice.ok ? 'text-emerald-700' : 'text-amber-800'
                                }`}
                              >
                                {notice.message}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">
                            Create or assign matching activity in Learning Content
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {classReport.teachingRecommendations.existingClassPlanGoals.length > 0 ? (
              <p className="text-xs text-slate-600">
                <strong>Existing Class Lesson Plan Goals:</strong>{' '}
                {classReport.teachingRecommendations.existingClassPlanGoals.join(' | ')}
              </p>
            ) : null}

            {/* Teacher Remarks & Planned Teaching Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="class-teacher-remarks"
                  className="text-xs font-bold text-slate-700"
                >
                  Teacher Remarks
                </label>
                <textarea
                  id="class-teacher-remarks"
                  rows={3}
                  value={teacherRemarks}
                  onChange={(e) => setTeacherRemarks(e.target.value)}
                  placeholder="Enter observations on class pronunciation progress..."
                  className="no-print w-full rounded border border-slate-300 p-2.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
                <div className="print-only-block hidden border border-slate-300 rounded p-2.5 min-h-[64px] text-xs text-slate-800 whitespace-pre-wrap">
                  {teacherRemarks.trim() ||
                    '(Space reserved for teacher remarks and class observations)'}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="class-planned-actions"
                  className="text-xs font-bold text-slate-700"
                >
                  Planned Teaching Actions
                </label>
                <textarea
                  id="class-planned-actions"
                  rows={3}
                  value={plannedActions}
                  onChange={(e) => setPlannedActions(e.target.value)}
                  placeholder="Record planned group activities or classroom adjustments..."
                  className="no-print w-full rounded border border-slate-300 p-2.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
                <div className="print-only-block hidden border border-slate-300 rounded p-2.5 min-h-[64px] text-xs text-slate-800 whitespace-pre-wrap">
                  {plannedActions.trim() ||
                    '(Space reserved for planned teaching actions)'}
                </div>
              </div>
            </div>
          </section>

          <footer className="pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              SpeakSteps Class Learning Progress Report — {classReport.classSummary.className}
            </span>
            <span>Reporting Period: {classReport.classSummary.reportingPeriodLabel}</span>
          </footer>
        </article>
      ) : null}

      {/* ============================================================
          INDIVIDUAL STUDENT LEARNING PROGRESS REPORT (WHITE A4 SHEET)
         ============================================================ */}
      {!loadingReport && reportType === 'individual' && studentReport ? (
        <article
          aria-label="Individual Student Learning Progress Report Preview"
          className="report-print-sheet bg-white text-slate-900 border border-slate-300 shadow-sm rounded-md max-w-[210mm] w-full mx-auto p-6 sm:p-10 flex flex-col gap-6 font-body"
        >
          {/* Document Header */}
          <header className="border-b-2 border-blue-900 pb-4 flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
              {studentReport.institutionName}
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="font-headline font-extrabold text-2xl text-slate-900">
                Individual Student Learning Progress Report
              </h1>
              <span className="text-xs text-slate-500">
                Generated: {formatReportDate(studentReport.generatedAt)}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Student: <strong>{studentReport.studentSummary.studentName}</strong> (
              {studentReport.studentSummary.studentCode}) &nbsp;|&nbsp; Class:{' '}
              <strong>{studentReport.studentSummary.className}</strong> &nbsp;|&nbsp; Reporting
              Period: <strong>{studentReport.studentSummary.reportingPeriodLabel}</strong>
            </p>
          </header>

          {/* Section A: Student Information and Summary */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              A. Student Information and Summary
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 bg-slate-50 border border-slate-200 rounded p-3.5 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">Student Name</span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.studentName} (
                  {studentReport.studentSummary.studentCode})
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Class</span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.className}
                  {studentReport.studentSummary.classCode
                    ? ` (${studentReport.studentSummary.classCode})`
                    : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Learning Level</span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.learningLevel || 'Not specified'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Reporting Period</span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.reportingPeriodLabel}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Total Practice Attempts
                </span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.totalPracticeAttempts} (
                  {studentReport.studentSummary.validAssessmentCount} valid AI-assessed)
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Completed Learning Activities
                </span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.completedActivities} of{' '}
                  {studentReport.studentSummary.assignedActivities} assigned
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Active Practice Days</span>
                <strong className="text-slate-900">
                  {studentReport.studentSummary.activePracticeDays}{' '}
                  {studentReport.studentSummary.activePracticeDays === 1 ? 'day' : 'days'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Overall Pronunciation Status
                </span>
                <ReportStatusBadge status={studentReport.studentSummary.overallStatus} />
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">
                  Overall Assessed Accuracy
                </span>
                <strong className="text-slate-900">
                  {formatScoreOrUnassessed(studentReport.studentSummary.overallAccuracy)}
                </strong>
              </div>
              {studentReport.studentSummary.practiceDurationAvailable ? (
                <div>
                  <span className="text-slate-500 block text-[11px]">
                    Recorded Audio Practice Time
                  </span>
                  <strong className="text-slate-900">
                    {formatDurationSeconds(studentReport.studentSummary.practiceDurationSeconds)}
                  </strong>
                </div>
              ) : null}
            </div>

            <p className="text-xs text-slate-800 leading-relaxed">
              {studentReport.studentSummary.developmentSummary}
            </p>
            {studentReport.studentSummary.existingLearningGoals.length > 0 ? (
              <p className="text-xs text-slate-600">
                <strong>Current Assigned Learning Goals:</strong>{' '}
                {studentReport.studentSummary.existingLearningGoals.join(' | ')}
              </p>
            ) : null}
          </section>

          {/* Section B: Pronunciation Skill Analysis */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              B. Pronunciation Skill Analysis
            </h2>
            {[
              ...studentReport.skillAnalysis.patternGroups,
              ...studentReport.skillAnalysis.phonemeSkills,
            ].length === 0 ? (
              <p className="text-xs text-slate-600 italic">
                Not Yet Assessed — no pronunciation patterns or target phonemes have been recorded in this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Target Sound / Pattern
                      </th>
                      <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                        Current Status
                      </th>
                      <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                        Current Avg
                      </th>
                      <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                        Previous Avg
                      </th>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Recent Trend
                      </th>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Relevant Target Words
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...studentReport.skillAnalysis.patternGroups,
                      ...studentReport.skillAnalysis.phonemeSkills,
                    ].map((row) => (
                      <tr key={`${row.categoryLabel}-${row.soundOrPattern}`}>
                        <td className="border border-slate-300 px-2.5 py-2">
                          <strong className="text-slate-900">{row.soundOrPattern}</strong>
                          <span className="block text-[10.5px] text-slate-500">
                            {row.categoryLabel}
                            {row.unassessedAttemptCount > 0 && row.validAssessmentCount === 0
                              ? ` (${row.unassessedAttemptCount} unassessed try)`
                              : ''}
                          </span>
                        </td>
                        <td className="border border-slate-300 px-2 py-2 text-center">
                          <ReportStatusBadge status={row.currentStatus} />
                        </td>
                        <td className="border border-slate-300 px-2 py-2 text-center tabular-nums font-semibold">
                          {formatScoreOrUnassessed(row.currentAccuracy)}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 text-center tabular-nums text-slate-600">
                          {row.previousAccuracy !== null ? `${row.previousAccuracy}%` : '—'}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                          {row.trend}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                          {row.targetWords.join(', ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section C: Word-Level Examples */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              C. Word-Level Examples
            </h2>
            {studentReport.wordExamples.length === 0 ? (
              <p className="text-xs text-slate-600 italic">
                No word-level practice examples were recorded during this reporting period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Target Word
                      </th>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Target Sound
                      </th>
                      <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                        Status
                      </th>
                      <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                        Latest / Best
                      </th>
                      <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                        Observation &amp; Audio
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentReport.wordExamples.map((ex) => (
                      <tr key={ex.targetWord}>
                        <td className="border border-slate-300 px-2.5 py-2 font-bold text-slate-900">
                          {ex.targetWord}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 font-mono text-[11px] text-slate-700">
                          {ex.targetSoundOrPhoneme}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 text-center">
                          <ReportStatusBadge status={ex.status} />
                        </td>
                        <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                          {ex.validAssessmentCount > 0
                            ? `${formatScoreOrUnassessed(ex.latestAccuracy)} / ${formatScoreOrUnassessed(ex.bestAccuracy)}`
                            : 'Not Yet Assessed'}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                          <p>{ex.observation}</p>
                          {ex.referenceAudioUrl || ex.studentAudioUrl ? (
                            <div className="no-print flex flex-wrap items-center gap-1.5 mt-1.5">
                              <InlineReportAudioButton
                                audioUrl={ex.referenceAudioUrl}
                                token={token}
                                label="Model Audio"
                              />
                              <InlineReportAudioButton
                                audioUrl={ex.studentAudioUrl}
                                token={token}
                                label="Child Recording"
                              />
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section D: Word Position and Pronunciation Context (omits unrecorded categories) */}
          {studentReport.positionAndContext.wordPositions.length > 0 ||
          studentReport.positionAndContext.pronunciationContexts.length > 0 ? (
            <section className="flex flex-col gap-2.5 report-avoid-break">
              <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
                D. Word Position and Pronunciation Context
              </h2>
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Analysis Dimension
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Recorded Category
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Status
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-center font-semibold">
                      Assessed Avg
                    </th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                      Examples
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {studentReport.positionAndContext.wordPositions.map((pos) => (
                    <tr key={`pos-${pos.label}`}>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-600">
                        Word Position
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900">
                        {pos.label}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center">
                        <ReportStatusBadge status={pos.status} />
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {formatScoreOrUnassessed(pos.averageAccuracy)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                        {pos.exampleTargets.join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                  {studentReport.positionAndContext.pronunciationContexts.map((ctx) => (
                    <tr key={`ctx-${ctx.label}`}>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-600">
                        Pronunciation Context
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900">
                        {ctx.label}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center">
                        <ReportStatusBadge status={ctx.status} />
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">
                        {formatScoreOrUnassessed(ctx.averageAccuracy)}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-slate-700">
                        {ctx.exampleTargets.join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {/* Section E: Pronunciation Improvement Trend */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              E. Pronunciation Improvement Trend
            </h2>
            <p className="text-xs text-slate-600">
              Compares {studentReport.studentSummary.studentName}&rsquo;s recent valid AI-assessed attempts against their own earlier baseline during {studentReport.studentSummary.reportingPeriodLabel}.
            </p>
            <ReportTrendChart points={studentReport.improvementTrend.points} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 pt-1">
              <div>
                <strong>Improving Patterns:</strong>{' '}
                {studentReport.improvementTrend.improvingPatterns.length > 0
                  ? studentReport.improvementTrend.improvingPatterns.join(', ')
                  : 'Not Enough Assessment Data'}
              </div>
              <div>
                <strong>Consistent Patterns:</strong>{' '}
                {studentReport.improvementTrend.consistentPatterns.length > 0
                  ? studentReport.improvementTrend.consistentPatterns.join(', ')
                  : 'None yet at 80%+ threshold'}
              </div>
              <div>
                <strong>Areas with Limited Improvement:</strong>{' '}
                {studentReport.improvementTrend.limitedImprovementAreas.length > 0
                  ? studentReport.improvementTrend.limitedImprovementAreas.join(', ')
                  : 'None identified'}
              </div>
              <div>
                <strong>Areas Without Sufficient Data:</strong>{' '}
                {studentReport.improvementTrend.insufficientDataAreas.length > 0
                  ? studentReport.improvementTrend.insufficientDataAreas.join(', ')
                  : 'None'}
              </div>
            </div>
          </section>

          {/* Section F: Recommended Next Learning Steps */}
          <section className="flex flex-col gap-2.5 report-avoid-break">
            <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950 border-b border-slate-300 pb-1">
              F. Recommended Next Learning Steps
            </h2>
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Priority Sound / Pattern
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Reason &amp; Suggested Target Words
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                    Recommended Activity, Goal &amp; Expected Outcome
                  </th>
                </tr>
              </thead>
              <tbody>
                {studentReport.recommendedNextSteps.map((step) => {
                  const notice = assignmentNotices[step.id];
                  return (
                    <tr key={step.id}>
                      <td className="border border-slate-300 px-2.5 py-2 font-bold text-slate-900 align-top">
                        {step.prioritySoundOrPattern}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 align-top space-y-1">
                        <p className="text-slate-800">{step.reason}</p>
                        {step.suggestedTargetWords.length > 0 ? (
                          <p className="text-slate-600">
                            <strong>Suggested Words:</strong>{' '}
                            {step.suggestedTargetWords.join(', ')}
                          </p>
                        ) : null}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 align-top space-y-1.5">
                        {step.recommendedActivity ? (
                          <p className="text-slate-900">
                            <strong>Recommended Activity:</strong>{' '}
                            {step.recommendedActivity.title}{' '}
                            <span className="text-[11px] text-slate-500">
                              ({step.recommendedActivity.activityType})
                            </span>
                          </p>
                        ) : null}
                        <p className="text-slate-700">
                          <strong>Learning Objective:</strong> {step.suggestedLearningObjective}
                        </p>
                        <p className="text-slate-700">
                          <strong>Expected Progress Indicator:</strong>{' '}
                          {step.expectedProgressIndicator}
                        </p>
                        <button
                          type="button"
                          disabled={assigningItemId === step.id}
                          onClick={() =>
                            void handleAssignRecommendationViaLessonPlan({
                              itemId: step.id,
                              priorityArea: step.prioritySoundOrPattern,
                              objective: step.suggestedLearningObjective,
                              activity: step.recommendedActivity,
                              target: {
                                studentId: studentReport.studentSummary.studentUuid,
                              },
                            })
                          }
                          className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-300 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-900 cursor-pointer disabled:opacity-50"
                        >
                          <ClipboardPlus className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {assigningItemId === step.id
                              ? 'Assigning...'
                              : 'Assign via Lesson Plan'}
                          </span>
                        </button>
                        {notice ? (
                          <p
                            className={`no-print text-[11px] ${
                              notice.ok ? 'text-emerald-700' : 'text-amber-800'
                            }`}
                          >
                            {notice.message}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* Section G: Teacher Remarks */}
          <section className="flex flex-col gap-2 report-avoid-break">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-1">
              <h2 className="font-headline font-bold text-sm uppercase tracking-wide text-blue-950">
                G. Teacher Remarks
              </h2>
              <div className="no-print flex items-center gap-2">
                {notesSaveNotice ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{notesSaveNotice}</span>
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleSaveStudentNotes()}
                  disabled={savingNotes}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3 h-3" aria-hidden="true" />
                  <span>{savingNotes ? 'Saving...' : 'Save Remarks to Student Profile'}</span>
                </button>
              </div>
            </div>

            <textarea
              rows={3}
              aria-label="Teacher remarks and follow-up observations"
              value={teacherRemarks}
              onChange={(e) => setTeacherRemarks(e.target.value)}
              placeholder="Add observations, classroom context, or follow-up pronunciation notes..."
              className="no-print w-full rounded border border-slate-300 p-2.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
            />
            <div className="print-only-block hidden border border-slate-300 rounded p-2.5 min-h-[68px] text-xs text-slate-800 whitespace-pre-wrap">
              {teacherRemarks.trim() ||
                '(Space reserved for teacher observations and follow-up notes)'}
            </div>
          </section>

          <footer className="pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3 h-3" aria-hidden="true" />
              <span>
                SpeakSteps Individual Student Progress Report —{' '}
                {studentReport.studentSummary.studentName}
              </span>
            </span>
            <span>Reporting Period: {studentReport.studentSummary.reportingPeriodLabel}</span>
          </footer>
        </article>
      ) : null}
    </div>
  );
}
