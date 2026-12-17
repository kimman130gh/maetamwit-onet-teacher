import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Download,
  Lock,
  LogOut,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Unlock,
} from 'lucide-react';
import {
  browserLocalStorage,
  isSupabaseConfigured,
  supabase,
  teacherAuthStorage,
} from '../lib/supabase';
import {
  clearSavedTeacherEmail,
  loadSavedTeacherEmail,
  saveTeacherEmail,
} from '../lib/authStorage';
import { usePwaStatus } from '../lib/pwa';
import {
  examMatchesSubject,
  getExamSubjects,
  getGradeGroupOptions,
  getSubjectOptions,
  isStandardGrade,
} from '../lib/examSubjects';
import {
  buildClassScoreReport,
  buildGainScoreRows,
  buildReportCsvFilename,
  buildScoreReportCsv,
  dedupeBestScores,
  getRoomsForGrade,
} from '../lib/scoreReport';
import type {
  ExamCatalogRow,
  QuestionBankRow,
  ScoreRow,
  SessionMonitorRow,
  StudentRosterRow,
} from '../types';

interface ExamDraft {
  question_count: number;
  time_limit_min: number;
  approved_rooms_text: string;
  pin: string;
  random_questions: boolean;
  random_choices: boolean;
  show_review: boolean;
  max_attempts: number;
  is_custom_attempts: boolean;
}

const THAI_LETTERS = ['', 'ก', 'ข', 'ค', 'ง'];
const PRESET_ATTEMPT_VALUES = new Set([0, 1, 2, 3, 4, 5, 6, 11]);

function buildDraftMap(
  exams: ExamCatalogRow[],
  pinMap: Record<string, string>
): Record<string, ExamDraft> {
  const drafts: Record<string, ExamDraft> = {};
  for (const ex of exams) {
    const maxAttempts =
      typeof ex.max_attempts === 'number' ? ex.max_attempts : ex.allow_retake ? 0 : 1;
    drafts[ex.id] = {
      question_count: ex.question_count,
      time_limit_min: ex.time_limit_min,
      approved_rooms_text: ex.approved_rooms.join(', '),
      pin: pinMap[ex.id] || '',
      random_questions: ex.random_questions,
      random_choices: ex.random_choices,
      show_review: ex.show_review,
      max_attempts: maxAttempts,
      is_custom_attempts: !PRESET_ATTEMPT_VALUES.has(maxAttempts),
    };
  }
  return drafts;
}

export default function TeacherDashboard() {
  const pwa = usePwaStatus();
  const [authChecked, setAuthChecked] = useState(false);
  const [teacherEmail, setTeacherEmail] = useState('');
  const [isTeacherAdmin, setIsTeacherAdmin] = useState(false);

  const [rememberMe, setRememberMe] = useState<boolean>(() => teacherAuthStorage.getRememberPref());
  const [loginEmail, setLoginEmail] = useState<string>(() =>
    teacherAuthStorage.getRememberPref() ? loadSavedTeacherEmail(browserLocalStorage) : ''
  );
  const [loginPass, setLoginPass] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<'approvals' | 'scores' | 'bank'>('approvals');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [catFilter, setCatFilter] = useState('ALL');
  const [exams, setExams] = useState<ExamCatalogRow[]>([]);
  const [examDrafts, setExamDrafts] = useState<Record<string, ExamDraft>>({});
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [roster, setRoster] = useState<StudentRosterRow[]>([]);
  const [activeSessions, setActiveSessions] = useState<SessionMonitorRow[]>([]);
  const [bankRows, setBankRows] = useState<QuestionBankRow[]>([]);
  const [bankGrade, setBankGrade] = useState('ม.2');
  const [bankIndicator, setBankIndicator] = useState('ALL');
  const [bankSearch, setBankSearch] = useState('');

  const [reportGrade, setReportGrade] = useState('ม.2');
  const [reportExamId, setReportExamId] = useState('');
  const [reportRoom, setReportRoom] = useState('ALL');
  const [includeUnsubmitted, setIncludeUnsubmitted] = useState(true);
  const [groupByRoom, setGroupByRoom] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [iosTipOpen, setIosTipOpen] = useState(false);

  const verifySession = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAuthChecked(true);
      return;
    }
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      setTeacherEmail('');
      setIsTeacherAdmin(false);
      setAuthChecked(true);
      return;
    }
    setTeacherEmail(session.user.email || '');
    const { data: adminRow } = await supabase
      .from('teacher_admins')
      .select('user_id')
      .eq('user_id', session.user.id)
      .maybeSingle();

    setIsTeacherAdmin(Boolean(adminRow));
    setAuthChecked(true);
  }, []);

  const fetchAllScores = useCallback(async (): Promise<ScoreRow[]> => {
    const pageSize = 1000;
    const all: ScoreRow[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('scores')
        .select('*')
        .order('submitted_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);
      if (error || !data || data.length === 0) break;
      all.push(...(data as ScoreRow[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }
    return all;
  }, []);

  const loadAllAdminData = useCallback(async () => {
    if (!isTeacherAdmin) return;
    const [exRes, secRes, allScores, sessRes, stRes] = await Promise.all([
      supabase.from('exams').select('*').order('order_no', { ascending: true }),
      supabase.from('exam_secrets').select('exam_id, require_pin'),
      fetchAllScores(),
      supabase
        .from('exam_sessions')
        .select('id, exam_id, grade, student_code, student_name, student_room, status, started_at')
        .eq('status', 'in_progress')
        .order('started_at', { ascending: false }),
      supabase
        .from('students')
        .select('id, student_id, title_prefix, name, classroom_id, grade_level, seat_number, status')
        .order('student_id', { ascending: true }),
    ]);

    const pm: Record<string, string> = {};
    if (secRes.data) {
      for (const r of secRes.data) pm[r.exam_id] = r.require_pin || '';
    }
    if (exRes.data) {
      const exList = exRes.data as ExamCatalogRow[];
      setExams(exList);
      setExamDrafts(buildDraftMap(exList, pm));
    }
    setScores(allScores);
    if (sessRes.data) setActiveSessions(sessRes.data as SessionMonitorRow[]);
    if (!stRes.error && stRes.data) {
      setRoster(stRes.data as StudentRosterRow[]);
    }
  }, [isTeacherAdmin, fetchAllScores]);

  const loadQuestionBank = useCallback(
    async (g: string) => {
      if (!isTeacherAdmin) return;
      const { data } = await supabase
        .from('questions')
        .select(
          'id, grade, subject, indicator, question_text, choice_1, choice_2, choice_3, choice_4, question_keys(correct_choice, explanation)'
        )
        .eq('grade', g)
        .order('id', { ascending: true });
      if (data) setBankRows(data as unknown as QuestionBankRow[]);
    },
    [isTeacherAdmin]
  );

  useEffect(() => {
    void verifySession();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void verifySession();
    });
    return () => subscription.unsubscribe();
  }, [verifySession]);

  useEffect(() => {
    if (!isTeacherAdmin) return;
    void loadAllAdminData();

    const ch = supabase
      .channel('teacher-pwa-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'exams' }, () => void loadAllAdminData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scores' }, () => void loadAllAdminData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'exam_sessions' }, () => void loadAllAdminData())
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [isTeacherAdmin, loadAllAdminData]);

  useEffect(() => {
    if (activeTab === 'bank' && isTeacherAdmin) {
      setBankIndicator('ALL');
      void loadQuestionBank(bankGrade);
    }
  }, [activeTab, bankGrade, isTeacherAdmin, loadQuestionBank]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setLoggingIn(true);
    try {
      teacherAuthStorage.setRememberPref(rememberMe);
      if (rememberMe) {
        saveTeacherEmail(browserLocalStorage, loginEmail);
      } else {
        clearSavedTeacherEmail(browserLocalStorage);
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPass,
      });
      if (error) throw error;
      await verifySession();
    } catch (err: unknown) {
      setAuthErr(err instanceof Error ? err.message : String(err));
    } finally {
      setLoggingIn(false);
    }
  };

  const updateDraft = (examId: string, patch: Partial<ExamDraft>) => {
    setExamDrafts((prev) => {
      const current = prev[examId];
      if (!current) return prev;
      return { ...prev, [examId]: { ...current, ...patch } };
    });
  };

  const toggleExamApproval = async (ex: ExamCatalogRow, nextState: boolean) => {
    setBusyId(ex.id);
    const { error } = await supabase
      .from('exams')
      .update({ approved: nextState, updated_at: new Date().toISOString() })
      .eq('id', ex.id);
    if (error) alert('อัปเดตไม่สำเร็จ: ' + error.message);
    await loadAllAdminData();
    setBusyId('');
  };

  const applyBulkApprovalTargets = async (
    targets: ExamCatalogRow[],
    label: string,
    nextState: boolean
  ) => {
    const ids = targets.map((t) => t.id);
    if (ids.length === 0) {
      alert('ไม่พบข้อสอบในกลุ่มที่ระบุ');
      return;
    }
    if (!window.confirm(`ยืนยัน ${label} (${ids.length} ชุด)?`)) return;

    const { error } = await supabase
      .from('exams')
      .update({ approved: nextState, updated_at: new Date().toISOString() })
      .in('id', ids);
    if (error) alert('ดำเนินการไม่สำเร็จ: ' + error.message);
    else alert(`ดำเนินการ ${label} เรียบร้อยแล้ว (${ids.length} ชุด)`);
    await loadAllAdminData();
  };

  const bulkApproval = async (
    scope: 'ALL_LOCK' | 'M1_PRE' | 'M1_POST' | 'M2_PRE' | 'M2_POST' | 'M3_PRE' | 'M3_POST',
    nextState: boolean
  ) => {
    const labelMap: Record<typeof scope, string> = {
      ALL_LOCK: 'ปิดอนุมัติข้อสอบทั้งหมดทันที',
      M1_PRE: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Pre-test ม.1 ทั้ง 10 แผน`,
      M1_POST: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Post-test ม.1 ทั้ง 10 แผน`,
      M2_PRE: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Pre-test ม.2 ทั้ง 10 แผน`,
      M2_POST: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Post-test ม.2 ทั้ง 10 แผน`,
      M3_PRE: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Pre-test ม.3 ทั้ง 10 แผน`,
      M3_POST: `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ Post-test ม.3 ทั้ง 10 แผน`,
    };
    const label = labelMap[scope];

    let targets = exams;
    if (scope === 'M1_PRE') targets = exams.filter((e) => e.id.startsWith('M1_P') && e.id.endsWith('_PRE'));
    else if (scope === 'M1_POST') targets = exams.filter((e) => e.id.startsWith('M1_P') && e.id.endsWith('_POST'));
    else if (scope === 'M2_PRE') targets = exams.filter((e) => e.id.startsWith('P') && e.id.endsWith('_PRE'));
    else if (scope === 'M2_POST') targets = exams.filter((e) => e.id.startsWith('P') && e.id.endsWith('_POST'));
    else if (scope === 'M3_PRE') targets = exams.filter((e) => e.id.startsWith('M3_P') && e.id.endsWith('_PRE'));
    else if (scope === 'M3_POST') targets = exams.filter((e) => e.id.startsWith('M3_P') && e.id.endsWith('_POST'));

    await applyBulkApprovalTargets(targets, label, nextState);
  };

  const bulkApprovalFiltered = async (
    mode: 'ALL' | 'PRE' | 'POST',
    nextState: boolean
  ) => {
    let targets = filteredExams;
    if (mode === 'PRE') {
      targets = filteredExams.filter((e) => e.category.includes('Pre-test') || e.id.endsWith('_PRE'));
    } else if (mode === 'POST') {
      targets = filteredExams.filter((e) => e.category.includes('Post-test') || e.id.endsWith('_POST'));
    }
    const modeLabel = mode === 'PRE' ? 'Pre-test' : mode === 'POST' ? 'Post-test' : 'ทุกชุด';
    const scopeLabel = [
      gradeFilter === 'ALL' ? 'ทุกชั้น/วิชา' : gradeFilter,
      subjectFilter === 'ALL' ? '' : subjectFilter,
    ]
      .filter(Boolean)
      .join(' • ');
    await applyBulkApprovalTargets(
      targets,
      `${nextState ? 'เปิด' : 'ปิด'}อนุมัติ ${modeLabel} (${scopeLabel})`,
      nextState
    );
  };

  const saveExamRowSettings = async (ex: ExamCatalogRow) => {
    const draft = examDrafts[ex.id];
    if (!draft) return;
    setBusyId(ex.id);

    const maxAttempts = Math.max(0, Math.min(99, Math.trunc(Number(draft.max_attempts))));
    const roomsArr = (draft.approved_rooms_text || 'ทั้งหมด')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const { error: exErr } = await supabase
      .from('exams')
      .update({
        time_limit_min: Math.max(1, Math.trunc(Number(draft.time_limit_min) || ex.time_limit_min)),
        question_count: Math.max(1, Math.trunc(Number(draft.question_count) || ex.question_count)),
        approved_rooms: roomsArr.length ? roomsArr : ['ทั้งหมด'],
        random_questions: Boolean(draft.random_questions),
        random_choices: Boolean(draft.random_choices),
        allow_retake: maxAttempts !== 1,
        max_attempts: maxAttempts,
        show_review: Boolean(draft.show_review),
        updated_at: new Date().toISOString(),
      })
      .eq('id', ex.id);

    if (exErr) {
      alert('บันทึกตั้งค่าไม่สำเร็จ: ' + exErr.message);
      setBusyId('');
      return;
    }

    const pinText = (draft.pin || '').trim();
    const { error: secErr } = await supabase
      .from('exam_secrets')
      .upsert({ exam_id: ex.id, require_pin: pinText, updated_at: new Date().toISOString() });

    if (secErr) alert('บันทึก PIN ไม่สำเร็จ: ' + secErr.message);
    else alert(`บันทึกการตั้งค่า ${ex.id} สำเร็จ!`);

    await loadAllAdminData();
    setBusyId('');
  };

  const gradeGroupOptions = useMemo(() => getGradeGroupOptions(exams), [exams]);
  const subjectOptions = useMemo(() => getSubjectOptions(exams), [exams]);

  const filteredExams = useMemo(() => {
    return exams.filter((e) => {
      if (gradeFilter !== 'ALL' && e.grade !== gradeFilter) return false;
      if (!examMatchesSubject(e, subjectFilter)) return false;
      if (catFilter !== 'ALL' && !e.category.includes(catFilter)) return false;
      return true;
    });
  }, [exams, gradeFilter, subjectFilter, catFilter]);

  const dedupedScores = useMemo(() => dedupeBestScores(scores), [scores]);

  const examScoreCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sc of dedupedScores) {
      counts[sc.exam_id] = (counts[sc.exam_id] || 0) + 1;
    }
    return counts;
  }, [dedupedScores]);

  const reportExamsForGrade = useMemo(
    () => exams.filter((e) => e.grade === reportGrade),
    [exams, reportGrade]
  );

  useEffect(() => {
    if (reportExamsForGrade.length === 0) {
      setReportExamId('');
      return;
    }
    if (!reportExamsForGrade.some((e) => e.id === reportExamId)) {
      const firstWithScores = reportExamsForGrade.find((e) => (examScoreCounts[e.id] || 0) > 0);
      setReportExamId((firstWithScores || reportExamsForGrade[0]).id);
    }
  }, [reportExamsForGrade, reportExamId, examScoreCounts]);

  const reportRooms = useMemo(
    () => getRoomsForGrade(reportGrade, roster, dedupedScores),
    [reportGrade, roster, dedupedScores]
  );

  useEffect(() => {
    if (reportRoom !== 'ALL' && !reportRooms.includes(reportRoom)) {
      setReportRoom('ALL');
    }
  }, [reportRoom, reportRooms]);

  const selectedReportExam = useMemo(
    () => exams.find((e) => e.id === reportExamId) || null,
    [exams, reportExamId]
  );

  const reportRows = useMemo(
    () =>
      buildClassScoreReport({
        grade: reportGrade,
        examId: reportExamId,
        roomFilter: reportRoom,
        groupByRoom,
        includeUnsubmitted,
        roster,
        scores: dedupedScores,
      }),
    [reportGrade, reportExamId, reportRoom, groupByRoom, includeUnsubmitted, roster, dedupedScores]
  );

  const reportSummary = useMemo(() => {
    const submitted = reportRows.filter((r) => r.status === 'submitted' && r.score !== null);
    const maleSubmitted = submitted.filter((r) => r.gender === 'male').length;
    const femaleSubmitted = submitted.filter((r) => r.gender === 'female').length;
    const totalScore = submitted.reduce((acc, r) => acc + (r.score || 0), 0);
    const totalPct = submitted.reduce((acc, r) => acc + (r.percentage || 0), 0);
    const maxScore = submitted.reduce((m, r) => Math.max(m, r.score || 0), 0);
    const minScore =
      submitted.length > 0
        ? submitted.reduce((m, r) => Math.min(m, r.score || 0), Number.POSITIVE_INFINITY)
        : 0;
    return {
      totalRows: reportRows.length,
      submittedCount: submitted.length,
      notSubmittedCount: reportRows.length - submitted.length,
      maleSubmitted,
      femaleSubmitted,
      avgScore: submitted.length > 0 ? (totalScore / submitted.length).toFixed(2) : '-',
      avgPct: submitted.length > 0 ? (totalPct / submitted.length).toFixed(1) : '-',
      maxScore: submitted.length > 0 ? maxScore : '-',
      minScore: submitted.length > 0 ? minScore : '-',
      examMaxScore: submitted[0]?.maxScore ?? selectedReportExam?.question_count ?? '-',
    };
  }, [reportRows, selectedReportExam]);

  const gainRows = useMemo(
    () =>
      buildGainScoreRows({
        gradeFilter: reportGrade,
        roomFilter: reportRoom,
        groupByRoom,
        roster,
        scores: dedupedScores,
      }),
    [reportGrade, reportRoom, groupByRoom, roster, dedupedScores]
  );

  const bankIndicators = useMemo(() => {
    const set = new Set<string>();
    for (const q of bankRows) {
      if (q.indicator) set.add(q.indicator);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [bankRows]);

  const filteredBankRows = useMemo(() => {
    const kw = bankSearch.trim().toLowerCase();
    return bankRows.filter((q) => {
      if (bankIndicator !== 'ALL' && q.indicator !== bankIndicator) return false;
      if (!kw) return true;
      return (
        q.id.toLowerCase().includes(kw) ||
        q.question_text.toLowerCase().includes(kw) ||
        q.indicator.toLowerCase().includes(kw)
      );
    });
  }, [bankRows, bankIndicator, bankSearch]);

  const exportCsv = () => {
    if (!reportExamId || reportRows.length === 0) return;
    const csv = buildScoreReportCsv(reportRows, {
      examId: selectedReportExam?.id || reportExamId,
      examTitle: selectedReportExam?.title || reportExamId,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildReportCsvFilename(reportGrade, reportExamId, reportRoom);
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderAttemptControl = (ex: ExamCatalogRow, draft: ExamDraft) => {
    const currentVal = draft.max_attempts;
    const isCustom = draft.is_custom_attempts || !PRESET_ATTEMPT_VALUES.has(currentVal);
    const retakeVal = Math.max(0, currentVal > 0 ? currentVal - 1 : 0);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <select
          className="input"
          style={{ padding: '5px 7px', fontSize: 12 }}
          value={isCustom ? 'custom' : String(currentVal)}
          onChange={(e) => {
            if (e.target.value === 'custom') {
              updateDraft(ex.id, {
                is_custom_attempts: true,
                max_attempts: currentVal <= 1 ? 2 : currentVal,
              });
            } else {
              updateDraft(ex.id, {
                is_custom_attempts: false,
                max_attempts: Number(e.target.value),
              });
            }
          }}
        >
          <option value="1">ไม่ให้สอบซ้ำ (รวม 1 ครั้ง)</option>
          <option value="2">ซ้ำได้ 1 ครั้ง (รวม 2 ครั้ง)</option>
          <option value="3">ซ้ำได้ 2 ครั้ง (รวม 3 ครั้ง)</option>
          <option value="4">ซ้ำได้ 3 ครั้ง (รวม 4 ครั้ง)</option>
          <option value="5">ซ้ำได้ 4 ครั้ง (รวม 5 ครั้ง)</option>
          <option value="6">ซ้ำได้ 5 ครั้ง (รวม 6 ครั้ง)</option>
          <option value="11">ซ้ำได้ 10 ครั้ง (รวม 11 ครั้ง)</option>
          <option value="0">ซ้ำได้ไม่จำกัด (∞)</option>
          <option value="custom">กำหนดจำนวนซ้ำเอง...</option>
        </select>
        {isCustom && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
            <span>ซ้ำได้</span>
            <input
              type="number"
              className="input"
              min={0}
              max={98}
              value={retakeVal}
              onChange={(e) => {
                const k = Math.max(0, Math.min(98, Math.trunc(Number(e.target.value) || 0)));
                updateDraft(ex.id, { max_attempts: k + 1, is_custom_attempts: true });
              }}
              style={{ padding: '3px 6px', width: 54, fontSize: 12 }}
            />
            <span style={{ color: 'var(--muted)' }}>ครั้ง (รวม {retakeVal + 1})</span>
          </div>
        )}
      </div>
    );
  };

  if (!authChecked) {
    return (
      <div className="container">
        <div className="card">กำลังตรวจสอบสิทธิ์ครูผู้สอน...</div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="teacher-header">
        <div className="brand-row">
          <div className="brand-badge">TEACHER PWA</div>
          <div>
            <h1 style={{ fontSize: 17 }}>ระบบบริหารจัดการทดสอบวัดผลการเรียนออนไลน์ (สำหรับครู)</h1>
            <p style={{ fontSize: 12, color: '#cbd5e1' }}>
              {isTeacherAdmin
                ? `ล็อกอินแล้ว: ${teacherEmail} • Realtime เชื่อมต่ออยู่`
                : 'แอปบริหารจัดการหลังบ้านสำหรับครูผู้สอน โรงเรียนแม่ต๋ำตาดควันวิทยาคม'}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {pwa.canInstall && !pwa.isStandalone && (
            <button className="btn btn-teal" onClick={() => void pwa.promptInstall()}>
              <Smartphone size={15} /> ติดตั้งแอปลงเครื่อง
            </button>
          )}
          {!pwa.canInstall && pwa.isIosSafari && !pwa.isStandalone && (
            <button className="btn btn-teal" onClick={() => setIosTipOpen((v) => !v)}>
              <Smartphone size={15} /> วิธีติดตั้งบน iPhone/iPad
            </button>
          )}
          {pwa.isStandalone && (
            <span
              style={{
                background: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid rgba(16, 185, 129, 0.45)',
                color: '#a7f3d0',
                padding: '5px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              ✓ โหมดแอปติดตั้ง
            </span>
          )}
          {isTeacherAdmin && (
            <>
              <span
                style={{
                  background: 'rgba(255, 255, 255, 0.12)',
                  color: '#e2e8f0',
                  padding: '5px 10px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {rememberMe ? '📌 ค้างระบบไว้' : '⏱ เซสชั่นชั่วคราว'}
              </span>
              <button className="btn btn-danger" onClick={() => void bulkApproval('ALL_LOCK', false)}>
                <Lock size={15} /> ปิดสอบทุกชุด
              </button>
              <button className="btn btn-secondary" onClick={() => void supabase.auth.signOut()}>
                <LogOut size={15} /> ออกจากระบบ
              </button>
            </>
          )}
        </div>
      </header>

      <main className="container" style={{ flex: 1 }}>
        {pwa.updateReady && (
          <div
            className="card"
            style={{
              background: '#eff6ff',
              borderColor: '#93c5fd',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 14, color: '#1e3a8a', fontWeight: 600 }}>
              🔄 พบเวอร์ชันใหม่ของแอปครู กดอัปเดตเพื่อให้เป็นเวอร์ชันล่าสุดทันที
            </div>
            <button className="btn btn-primary" onClick={pwa.applyUpdate}>
              <RefreshCw size={15} /> อัปเดตตอนนี้
            </button>
          </div>
        )}

        {iosTipOpen && (
          <div className="card" style={{ background: '#f0fdfa', borderColor: '#5eead4', fontSize: 14 }}>
            <strong>วิธีติดตั้งเป็นแอปบน iPhone / iPad (Safari):</strong> กดปุ่ม <strong>แชร์ (Share ⬆)</strong> ด้านล่างหรือด้านบน → เลือก{' '}
            <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong> แอปจะอัปเดตอัตโนมัติทุกครั้งที่เปิดใช้งาน
          </div>
        )}

        {!isSupabaseConfigured && (
          <div className="card" style={{ borderColor: 'var(--red)', background: '#fef2f2' }}>
            <h3 style={{ color: 'var(--red)' }}>⚠ ยังไม่ได้กำหนดค่าเชื่อมต่อ Supabase (.env.local)</h3>
            <p style={{ marginTop: 6, fontSize: 14 }}>
              คัดลอก <code>.env.example</code> เป็น <code>.env.local</code> แล้วใส่ <code>VITE_SUPABASE_URL</code> และ{' '}
              <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>
            </p>
          </div>
        )}

        {!isTeacherAdmin ? (
          <div className="card" style={{ maxWidth: 460, margin: '36px auto' }}>
            <h2 style={{ color: 'var(--navy)', marginBottom: 6 }}>🔐 เข้าสู่ระบบสำหรับครูผู้สอน</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 16 }}>
              ใช้บัญชีอีเมลครูที่ลงทะเบียนไว้ใน Supabase Auth และมีสิทธิ์ในตาราง <code>teacher_admins</code>
            </p>
            {teacherEmail && (
              <div style={{ padding: 12, background: '#fef3c7', color: '#92400e', borderRadius: 8, fontSize: 13, marginBottom: 14 }}>
                <ShieldAlert size={16} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                บัญชี <strong>{teacherEmail}</strong> ยังไม่ได้รับสิทธิ์ในตาราง <code>public.teacher_admins</code> กรุณารัน SQL เพิ่มสิทธิ์:
                <pre style={{ marginTop: 6, background: '#fff', padding: 8, borderRadius: 6, overflowX: 'auto', fontSize: 12 }}>
{`INSERT INTO public.teacher_admins (user_id, email)
SELECT id, email FROM auth.users
WHERE email = '${teacherEmail}';`}
                </pre>
              </div>
            )}
            <form onSubmit={(e) => void handleLogin(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ fontWeight: 600, fontSize: 14 }}>อีเมลครูผู้สอน</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="kimman130@maetamwit.ac.th"
                />
              </div>
              <div>
                <label style={{ fontWeight: 600, fontSize: 14 }}>รหัสผ่าน</label>
                <input
                  className="input"
                  type="password"
                  required
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '10px 12px',
                  background: '#f8fafc',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  cursor: 'pointer',
                  fontSize: 13.5,
                }}
              >
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>จดจำการเข้าสู่ระบบและค้างระบบไว้</strong>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    เมื่อเปิดแอปครั้งถัดไปไม่ต้องกรอกรหัสผ่านใหม่ (หากไม่ติ๊ก ระบบจะออกเมื่อปิดแอป)
                  </div>
                </span>
              </label>
              {authErr && <div style={{ color: 'var(--red)', fontSize: 13 }}>{authErr}</div>}
              <button className="btn btn-primary" type="submit" disabled={loggingIn} style={{ padding: 11 }}>
                {loggingIn ? 'กำลังตรวจสอบ...' : '🔓 เข้าสู่ระบบบริหารจัดการ'}
              </button>
            </form>
          </div>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  ชุดข้อสอบทั้งหมด ({gradeGroupOptions.length || 3} ระดับ/วิชา)
                </div>
                <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--navy)' }}>{exams.length} ชุด</div>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>กำลังอนุมัติเปิดสอบอยู่</div>
                <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--green)' }}>
                  {exams.filter((e) => e.approved).length} ชุด
                </div>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>นักเรียนกำลังทำข้อสอบสด</div>
                <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--amber)' }}>
                  <Radio size={19} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {activeSessions.length} คน
                </div>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>ผลคะแนนที่บันทึก (คน×ชุด)</div>
                <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--blue)' }}>{dedupedScores.length} รายการ</div>
              </div>
            </div>

            <div className="desktop-tabs">
              <button className={`btn ${activeTab === 'approvals' ? 'btn-navy' : 'btn-secondary'}`} onClick={() => setActiveTab('approvals')}>
                <Unlock size={16} /> 1. อนุมัติเปิด-ปิดชุดสอบ ({exams.length} ชุด)
              </button>
              <button className={`btn ${activeTab === 'scores' ? 'btn-navy' : 'btn-secondary'}`} onClick={() => setActiveTab('scores')}>
                <Activity size={16} /> 2. มอนิเตอร์สด & รายงานผลคะแนน
              </button>
              <button className={`btn ${activeTab === 'bank' ? 'btn-navy' : 'btn-secondary'}`} onClick={() => setActiveTab('bank')}>
                <BookOpen size={16} /> 3. คลังข้อสอบ & เฉลย
              </button>
            </div>

            {activeTab === 'approvals' && (
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select className="input" style={{ width: 190 }} value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)}>
                      <option value="ALL">ทุกชั้น / ทุกวิชา ({exams.length})</option>
                      {gradeGroupOptions.map((g) => (
                        <option key={g} value={g}>
                          {isStandardGrade(g) ? `ระดับชั้น ${g}` : g}
                        </option>
                      ))}
                    </select>
                    <select className="input" style={{ width: 255 }} value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
                      <option value="ALL">ทุกรายวิชา ({subjectOptions.length} วิชา)</option>
                      {subjectOptions.map((subj) => (
                        <option key={subj} value={subj}>
                          {subj}
                        </option>
                      ))}
                    </select>
                    <select className="input" style={{ width: 195 }} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                      <option value="ALL">ทุกประเภทแบบทดสอบ</option>
                      <option value="Pre-test">ก่อนเรียน (Pre-test)</option>
                      <option value="Post-test">หลังเรียน (Post-test)</option>
                      <option value="ท้ายหน่วย">ท้ายหน่วย (Unit)</option>
                      <option value="ภาคเรียน">กลางภาค / ปลายภาค</option>
                      <option value="คลังตัวชี้วัด">คลังรายตัวชี้วัด</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button className="btn btn-teal" onClick={() => void bulkApprovalFiltered('PRE', true)}>
                      🔓 เปิด Pre (ที่กรอง)
                    </button>
                    <button className="btn btn-primary" onClick={() => void bulkApprovalFiltered('POST', true)}>
                      🔓 เปิด Post (ที่กรอง)
                    </button>
                    <button className="btn btn-success" onClick={() => void bulkApprovalFiltered('ALL', true)}>
                      🔓 เปิดทั้งหมด ({filteredExams.length})
                    </button>
                    <button className="btn btn-danger" onClick={() => void bulkApprovalFiltered('ALL', false)}>
                      🔒 ปิดทั้งหมด ({filteredExams.length})
                    </button>
                    <button className="btn btn-secondary" onClick={() => void loadAllAdminData()} title="รีเฟรชข้อมูล">
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14, fontSize: 12 }}>
                  <span style={{ color: 'var(--muted)', fontWeight: 600 }}>ปุ่มด่วน ม.1–ม.3:</span>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M1_PRE', true)}>เปิด Pre ม.1</button>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M1_POST', true)}>เปิด Post ม.1</button>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M2_PRE', true)}>เปิด Pre ม.2</button>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M2_POST', true)}>เปิด Post ม.2</button>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M3_PRE', true)}>เปิด Pre ม.3</button>
                  <button className="btn btn-secondary" style={{ padding: '4px 10px', minHeight: 30, fontSize: 12 }} onClick={() => void bulkApproval('M3_POST', true)}>เปิด Post ม.3</button>
                </div>

                {/* Desktop Table */}
                <div className="desktop-only" style={{ overflowX: 'auto' }}>
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th style={{ width: 70 }}>อนุมัติ</th>
                        <th style={{ width: 95 }}>สถานะ</th>
                        <th>ชุดสอบ / ตัวชี้วัด</th>
                        <th style={{ width: 70 }}>ข้อสอบ</th>
                        <th style={{ width: 70 }}>เวลา(น.)</th>
                        <th style={{ width: 185 }}>ทดสอบซ้ำ (จำนวนครั้ง)</th>
                        <th style={{ width: 120 }}>ห้องที่เข้าสอบ</th>
                        <th style={{ width: 90 }}>PIN เข้าสอบ</th>
                        <th style={{ width: 135 }}>ตั้งค่าสุ่ม & เฉลย</th>
                        <th style={{ width: 100 }}>บันทึก</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExams.map((ex) => {
                        const draft = examDrafts[ex.id];
                        if (!draft) return null;
                        return (
                          <tr key={ex.id} style={{ background: ex.approved ? '#f0fdf4' : '#ffffff' }}>
                            <td style={{ textAlign: 'center' }}>
                              <label className="switch">
                                <input
                                  type="checkbox"
                                  checked={ex.approved}
                                  disabled={busyId === ex.id}
                                  onChange={(e) => void toggleExamApproval(ex, e.target.checked)}
                                />
                                <span className="slider" />
                              </label>
                            </td>
                            <td>
                              <span
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  fontSize: 12,
                                  fontWeight: 700,
                                  background: ex.approved ? '#dcfce7' : '#fee2e2',
                                  color: ex.approved ? '#166534' : '#991b1b',
                                }}
                              >
                                {ex.approved ? '🟢 อนุมัติ' : '🔒 ปิดอยู่'}
                              </span>
                            </td>
                            <td>
                              <div style={{ fontWeight: 700, color: 'var(--navy)' }}>
                                [{ex.grade}] {ex.id} — {ex.title}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                                {ex.category} | {ex.indicators}
                              </div>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                                {getExamSubjects(ex).map((subj) => (
                                  <span
                                    key={subj}
                                    style={{
                                      background: '#eff6ff',
                                      color: '#1e40af',
                                      border: '1px solid #bfdbfe',
                                      padding: '1px 7px',
                                      borderRadius: 999,
                                      fontSize: 11,
                                      fontWeight: 600,
                                    }}
                                  >
                                    {subj}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input"
                                value={draft.question_count}
                                min={1}
                                max={40}
                                onChange={(e) => updateDraft(ex.id, { question_count: Number(e.target.value) })}
                                style={{ padding: '4px 6px' }}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input"
                                value={draft.time_limit_min}
                                min={1}
                                max={180}
                                onChange={(e) => updateDraft(ex.id, { time_limit_min: Number(e.target.value) })}
                                style={{ padding: '4px 6px' }}
                              />
                            </td>
                            <td>{renderAttemptControl(ex, draft)}</td>
                            <td>
                              <input
                                type="text"
                                className="input"
                                value={draft.approved_rooms_text}
                                onChange={(e) => updateDraft(ex.id, { approved_rooms_text: e.target.value })}
                                style={{ padding: '4px 6px', fontSize: 13 }}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                className="input"
                                value={draft.pin}
                                onChange={(e) => updateDraft(ex.id, { pin: e.target.value })}
                                placeholder="ว่าง=ไม่ใช้"
                                style={{ padding: '4px 6px', fontSize: 13 }}
                              />
                            </td>
                            <td style={{ fontSize: 12 }}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={draft.random_questions}
                                  onChange={(e) => updateDraft(ex.id, { random_questions: e.target.checked })}
                                />{' '}
                                สุ่มข้อ
                              </label>
                              <br />
                              <label>
                                <input
                                  type="checkbox"
                                  checked={draft.random_choices}
                                  onChange={(e) => updateDraft(ex.id, { random_choices: e.target.checked })}
                                />{' '}
                                สุ่มช้อยส์
                              </label>
                              <br />
                              <label>
                                <input
                                  type="checkbox"
                                  checked={draft.show_review}
                                  onChange={(e) => updateDraft(ex.id, { show_review: e.target.checked })}
                                />{' '}
                                แสดงเฉลย
                              </label>
                            </td>
                            <td>
                              <button
                                className="btn btn-primary"
                                style={{ padding: '6px 10px', fontSize: 12, width: '100%' }}
                                disabled={busyId === ex.id}
                                onClick={() => void saveExamRowSettings(ex)}
                              >
                                <Save size={13} /> บันทึก
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="mobile-only">
                  {filteredExams.map((ex) => {
                    const draft = examDrafts[ex.id];
                    if (!draft) return null;
                    return (
                      <div key={ex.id} className={`approval-card ${ex.approved ? 'approved' : ''}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: 14 }}>
                              [{ex.grade}] {ex.id}
                            </div>
                            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>{ex.title}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                              {ex.category} | {ex.indicators}
                            </div>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                              {getExamSubjects(ex).map((subj) => (
                                <span
                                  key={subj}
                                  style={{
                                    background: '#eff6ff',
                                    color: '#1e40af',
                                    border: '1px solid #bfdbfe',
                                    padding: '1px 7px',
                                    borderRadius: 999,
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                >
                                  {subj}
                                </span>
                              ))}
                            </div>
                          </div>
                          <label className="switch" style={{ flexShrink: 0 }}>
                            <input
                              type="checkbox"
                              checked={ex.approved}
                              disabled={busyId === ex.id}
                              onChange={(e) => void toggleExamApproval(ex, e.target.checked)}
                            />
                            <span className="slider" />
                          </label>
                        </div>

                        <div className="approval-card-grid">
                          <div>
                            <label style={{ fontSize: 11, color: 'var(--muted)' }}>จำนวนข้อ</label>
                            <input
                              type="number"
                              className="input"
                              value={draft.question_count}
                              min={1}
                              max={40}
                              onChange={(e) => updateDraft(ex.id, { question_count: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <label style={{ fontSize: 11, color: 'var(--muted)' }}>เวลา (นาที)</label>
                            <input
                              type="number"
                              className="input"
                              value={draft.time_limit_min}
                              min={1}
                              max={180}
                              onChange={(e) => updateDraft(ex.id, { time_limit_min: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <label style={{ fontSize: 11, color: 'var(--muted)' }}>ห้องที่เข้าสอบ</label>
                            <input
                              type="text"
                              className="input"
                              value={draft.approved_rooms_text}
                              onChange={(e) => updateDraft(ex.id, { approved_rooms_text: e.target.value })}
                            />
                          </div>
                          <div>
                            <label style={{ fontSize: 11, color: 'var(--muted)' }}>PIN (ว่าง=ไม่ใช้)</label>
                            <input
                              type="text"
                              className="input"
                              value={draft.pin}
                              onChange={(e) => updateDraft(ex.id, { pin: e.target.value })}
                              placeholder="ว่าง=ไม่ใช้"
                            />
                          </div>
                        </div>

                        <div style={{ marginTop: 8 }}>
                          <label style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginBottom: 3 }}>
                            ทดสอบซ้ำ (จำนวนครั้ง)
                          </label>
                          {renderAttemptControl(ex, draft)}
                        </div>

                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13, marginTop: 10 }}>
                          <label>
                            <input
                              type="checkbox"
                              checked={draft.random_questions}
                              onChange={(e) => updateDraft(ex.id, { random_questions: e.target.checked })}
                            />{' '}
                            สุ่มข้อ
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={draft.random_choices}
                              onChange={(e) => updateDraft(ex.id, { random_choices: e.target.checked })}
                            />{' '}
                            สุ่มช้อยส์
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={draft.show_review}
                              onChange={(e) => updateDraft(ex.id, { show_review: e.target.checked })}
                            />{' '}
                            แสดงเฉลย
                          </label>
                        </div>

                        <button
                          className="btn btn-primary"
                          style={{ width: '100%', marginTop: 10 }}
                          disabled={busyId === ex.id}
                          onClick={() => void saveExamRowSettings(ex)}
                        >
                          <Save size={14} /> บันทึกการตั้งค่า {ex.id}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'scores' && (
              <>
                <div className="card">
                  <h3 style={{ color: 'var(--navy)', marginBottom: 10 }}>
                    📡 นักเรียนที่กำลังสอบอยู่ในขณะนี้ ({activeSessions.length} คน — Realtime)
                  </h3>
                  {activeSessions.length === 0 ? (
                    <p style={{ fontSize: 14, color: 'var(--muted)' }}>ไม่มีผู้สอบที่กำลังทำข้อสอบค้างอยู่</p>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="tbl">
                        <thead>
                          <tr>
                            <th>ชุดสอบ</th>
                            <th>ห้อง</th>
                            <th>รหัส</th>
                            <th>ชื่อ-สกุล</th>
                            <th>เวลาเริ่มสอบ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeSessions.map((s) => (
                            <tr key={s.id}>
                              <td><strong>{s.exam_id}</strong></td>
                              <td>{s.student_room}</td>
                              <td>{s.student_code}</td>
                              <td>{s.student_name}</td>
                              <td>{new Date(s.started_at).toLocaleTimeString('th-TH')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start', marginBottom: 14 }}>
                    <div>
                      <h3 style={{ color: 'var(--navy)' }}>📊 รายงานผลคะแนนรายแบบทดสอบ (ทั้งระดับชั้น)</h3>
                      <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                        เรียงลำดับ ชาย → หญิง → รหัสนักเรียน (จับคู่คำนำหน้า/ห้องจากทะเบียนนักเรียน{' '}
                        {roster.length > 0 ? `${roster.length} คน` : '—'} • แสดงคะแนนสูงสุดของแต่ละคน)
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button className="btn btn-secondary" onClick={() => void loadAllAdminData()} title="รีเฟรชข้อมูล">
                        <RefreshCw size={15} /> รีเฟรช
                      </button>
                      <button
                        className="btn btn-success"
                        disabled={!reportExamId || reportRows.length === 0}
                        onClick={exportCsv}
                      >
                        <Download size={15} /> Export CSV ({reportRows.length} คน)
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginBottom: 12 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)', display: 'block', marginBottom: 4 }}>
                        1. ระดับชั้น / รายวิชา
                      </label>
                      <select
                        className="input"
                        value={reportGrade}
                        onChange={(e) => {
                          setReportGrade(e.target.value);
                          setReportRoom('ALL');
                        }}
                      >
                        {(gradeGroupOptions.length > 0 ? gradeGroupOptions : ['ม.1', 'ม.2', 'ม.3']).map((g) => (
                          <option key={g} value={g}>
                            {isStandardGrade(g) ? `ระดับชั้น ${g}` : g}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)', display: 'block', marginBottom: 4 }}>
                        2. แบบทดสอบ ({reportExamsForGrade.length} ชุดใน {reportGrade})
                      </label>
                      <select className="input" value={reportExamId} onChange={(e) => setReportExamId(e.target.value)}>
                        {reportExamsForGrade.map((ex) => {
                          const cnt = examScoreCounts[ex.id] || 0;
                          return (
                            <option key={ex.id} value={ex.id}>
                              [{ex.id}] {ex.title} {cnt > 0 ? `• (ส่งแล้ว ${cnt} คน)` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)', display: 'block', marginBottom: 4 }}>
                        3. ห้องเรียน
                      </label>
                      <select className="input" value={reportRoom} onChange={(e) => setReportRoom(e.target.value)}>
                        <option value="ALL">
                          {isStandardGrade(reportGrade)
                            ? `ทุกห้อง (ทั้งระดับชั้น ${reportGrade})`
                            : 'ทุกห้องที่มีผู้ส่งสอบ'}
                        </option>
                        {reportRooms.map((r) => (
                          <option key={r} value={r}>
                            {isStandardGrade(r) ? `ทั้งชั้น ${r}` : r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14, fontSize: 13 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={includeUnsubmitted}
                        onChange={(e) => setIncludeUnsubmitted(e.target.checked)}
                      />
                      แสดงรายชื่อนักเรียนที่ยังไม่สอบด้วย (อ้างอิงทะเบียนนักเรียน)
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={groupByRoom}
                        onChange={(e) => setGroupByRoom(e.target.checked)}
                      />
                      แยกจัดกลุ่มตามห้องเรียนก่อนเรียง ชาย → หญิง → รหัส
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 14 }}>
                    <div style={{ background: '#f8fafc', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>รายชื่อในรายงาน</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--navy)' }}>{reportSummary.totalRows} คน</div>
                    </div>
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ fontSize: 12, color: '#166534' }}>ส่งแล้ว (ช {reportSummary.maleSubmitted} / ญ {reportSummary.femaleSubmitted})</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: '#15803d' }}>{reportSummary.submittedCount} คน</div>
                    </div>
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ fontSize: 12, color: '#991b1b' }}>ยังไม่สอบ</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: '#b91c1c' }}>{reportSummary.notSubmittedCount} คน</div>
                    </div>
                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ fontSize: 12, color: '#1e40af' }}>เฉลี่ย (เต็ม {reportSummary.examMaxScore})</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: '#1d4ed8' }}>
                        {reportSummary.avgScore} {reportSummary.avgPct !== '-' ? `(${reportSummary.avgPct}%)` : ''}
                      </div>
                    </div>
                    <div style={{ background: '#f8fafc', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>สูงสุด / ต่ำสุด</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--navy)' }}>
                        {reportSummary.maxScore} / {reportSummary.minScore}
                      </div>
                    </div>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th style={{ width: 52, textAlign: 'center' }}>ลำดับ</th>
                          <th style={{ width: 95 }}>รหัสนักเรียน</th>
                          <th style={{ width: 70, textAlign: 'center' }}>เพศ</th>
                          <th>ชื่อ-นามสกุล</th>
                          <th style={{ width: 85 }}>ห้อง</th>
                          <th style={{ width: 60, textAlign: 'center' }}>เลขที่</th>
                          <th style={{ width: 130 }}>สถานะ</th>
                          <th style={{ width: 95, textAlign: 'center' }}>คะแนน</th>
                          <th style={{ width: 80, textAlign: 'center' }}>ร้อยละ</th>
                          <th style={{ width: 155 }}>วันเวลาที่บันทึก</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportRows.length === 0 ? (
                          <tr>
                            <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)', padding: 20 }}>
                              ไม่พบข้อมูลนักเรียนหรือผลคะแนนตามตัวกรองที่เลือก
                            </td>
                          </tr>
                        ) : (
                          reportRows.map((r, idx) => (
                            <tr
                              key={`${r.studentCode}-${idx}`}
                              style={{ background: r.status === 'not_submitted' ? '#fafafa' : '#ffffff' }}
                            >
                              <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{idx + 1}</td>
                              <td><code>{r.studentCode}</code></td>
                              <td style={{ textAlign: 'center' }}>
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    fontSize: 12,
                                    fontWeight: 700,
                                    background:
                                      r.gender === 'male'
                                        ? '#dbeafe'
                                        : r.gender === 'female'
                                        ? '#fce7f3'
                                        : '#e2e8f0',
                                    color:
                                      r.gender === 'male'
                                        ? '#1e40af'
                                        : r.gender === 'female'
                                        ? '#9d174d'
                                        : '#475569',
                                  }}
                                >
                                  {r.genderLabel}
                                </span>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600 }}>
                                  {r.fullName}
                                  {r.crossGrade && (
                                    <span style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#fef3c7', color: '#92400e' }}>
                                      ข้ามชั้น
                                    </span>
                                  )}
                                  {!r.inRoster && (
                                    <span style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#e2e8f0', color: '#475569' }}>
                                      นอกทะเบียน
                                    </span>
                                  )}
                                </div>
                                {r.enteredName && r.enteredName !== r.fullName && (
                                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                    ชื่อที่กรอกครั้งแรก: {r.enteredName}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div>{r.room || '-'}</div>
                                {r.enteredRoom && r.room && r.enteredRoom !== r.room && (
                                  <div style={{ fontSize: 11, color: '#b45309' }}>
                                    เลือกห้อง: {r.enteredRoom}
                                  </div>
                                )}
                              </td>
                              <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{r.seatNumber ?? '-'}</td>
                              <td>
                                {r.status === 'submitted' ? (
                                  <span style={{ color: '#15803d', fontWeight: 600, fontSize: 13 }}>
                                    ✔ ส่งแล้ว{r.attemptCount > 1 ? ` (${r.attemptCount} ครั้ง)` : ''}
                                  </span>
                                ) : (
                                  <span style={{ color: '#94a3b8', fontSize: 13 }}>ยังไม่สอบ</span>
                                )}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {r.score !== null ? <strong>{r.score}/{r.maxScore}</strong> : <span style={{ color: '#cbd5e1' }}>-</span>}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {r.percentage !== null ? `${r.percentage}%` : <span style={{ color: '#cbd5e1' }}>-</span>}
                              </td>
                              <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                                {r.submittedAt ? new Date(r.submittedAt).toLocaleString('th-TH') : '-'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <h3 style={{ color: 'var(--navy)', marginBottom: 10 }}>
                    📈 สรุปผลพัฒนาการ Pre-test vs Post-test — {reportGrade} {reportRoom === 'ALL' ? '(ทุกห้อง)' : `(${reportRoom})`}
                  </h3>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>ระดับชั้น</th>
                          <th>รหัส</th>
                          <th>เพศ</th>
                          <th>ชื่อ-สกุล</th>
                          <th>ห้อง</th>
                          <th>แผนที่</th>
                          <th>Pre-test</th>
                          <th>Post-test</th>
                          <th>Gain</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gainRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                              ยังไม่มีข้อมูล Pre/Post เปรียบเทียบในตัวกรองที่เลือก
                            </td>
                          </tr>
                        ) : (
                          gainRows.map((g, i) => (
                            <tr key={`${g.grade}-${g.studentCode}-${g.planNo}-${i}`}>
                              <td>
                                <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 700 }}>
                                  {g.grade}
                                </span>
                              </td>
                              <td><code>{g.studentCode}</code></td>
                              <td>{g.genderLabel}</td>
                              <td>{g.fullName}</td>
                              <td>{g.room}</td>
                              <td>แผนที่ {g.planNo}</td>
                              <td>{g.pre ?? '-'}</td>
                              <td>{g.post ?? '-'}</td>
                              <td style={{ fontWeight: 700, color: g.gain !== null && g.gain > 0 ? 'var(--green)' : g.gain !== null && g.gain < 0 ? 'var(--red)' : 'inherit' }}>
                                {g.gain === null ? '-' : `${g.gain >= 0 ? '+' : ''}${g.gain}`}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'bank' && (
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
                  <h3 style={{ color: 'var(--navy)' }}>
                    คลังข้อสอบพร้อมเฉลยลับ ({filteredBankRows.length}/{bankRows.length} ข้อ ใน {bankGrade})
                  </h3>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%', maxWidth: 560 }}>
                    <select className="input" style={{ flex: '1 1 160px' }} value={bankGrade} onChange={(e) => setBankGrade(e.target.value)}>
                      {(gradeGroupOptions.length > 0 ? gradeGroupOptions : ['ม.1', 'ม.2', 'ม.3']).map((g) => (
                        <option key={g} value={g}>
                          {isStandardGrade(g) ? `ชั้น ${g}` : g}
                        </option>
                      ))}
                    </select>
                    <select className="input" style={{ flex: '1 1 150px' }} value={bankIndicator} onChange={(e) => setBankIndicator(e.target.value)}>
                      <option value="ALL">ทุกตัวชี้วัด ({bankIndicators.length})</option>
                      {bankIndicators.map((ind) => (
                        <option key={ind} value={ind}>{ind}</option>
                      ))}
                    </select>
                    <input
                      type="search"
                      className="input"
                      style={{ flex: '2 1 180px' }}
                      placeholder="ค้นหาโจทย์หรือรหัสข้อ..."
                      value={bankSearch}
                      onChange={(e) => setBankSearch(e.target.value)}
                    />
                  </div>
                </div>
                {filteredBankRows.map((q, idx) => (
                  <div key={q.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
                    <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: 14 }}>
                      {idx + 1}. [{q.id}] ({q.indicator}) — {q.question_text}
                    </div>
                    <div style={{ fontSize: 13, marginTop: 6, color: '#334155' }}>
                      ก. {q.choice_1} | ข. {q.choice_2} | ค. {q.choice_3} | ง. {q.choice_4}
                    </div>
                    {q.question_keys && (
                      <div style={{ fontSize: 13, marginTop: 6, color: 'var(--green)', fontWeight: 600 }}>
                        ✔ เฉลย: ข้อ {THAI_LETTERS[q.question_keys.correct_choice]} — {q.question_keys.explanation}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {isTeacherAdmin && (
        <nav className="mobile-bottom-nav" aria-label="เมนูแอปครู">
          <button
            className={`mobile-nav-btn ${activeTab === 'approvals' ? 'active' : ''}`}
            onClick={() => setActiveTab('approvals')}
          >
            <Unlock size={18} />
            <span>อนุมัติสอบ</span>
          </button>
          <button
            className={`mobile-nav-btn ${activeTab === 'scores' ? 'active' : ''}`}
            onClick={() => setActiveTab('scores')}
          >
            <Activity size={18} />
            <span>คะแนน & CSV</span>
          </button>
          <button
            className={`mobile-nav-btn ${activeTab === 'bank' ? 'active' : ''}`}
            onClick={() => setActiveTab('bank')}
          >
            <BookOpen size={18} />
            <span>คลังข้อสอบ</span>
          </button>
        </nav>
      )}
    </div>
  );
}
