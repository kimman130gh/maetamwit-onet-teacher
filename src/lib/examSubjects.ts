import type { ExamCatalogRow } from '../types.ts';

export const SUBJECT_DESIGN_TECH = 'การออกแบบและเทคโนโลยี (ว 4.1)';
export const SUBJECT_COMP_SCI = 'วิทยาการคำนวณ (ว 4.2)';

const STANDALONE_SUBJECT_LABELS: Record<string, string> = {
  'วิชา MS Word': 'การใช้งานโปรแกรมประมวลผลคำ (MS Word)',
  'วิชา MS Excel': 'การใช้งานโปรแกรมตารางคำนวณ (MS Excel)',
  'วิชา MS PowerPoint': 'การใช้งานโปรแกรมนำเสนอ (MS PowerPoint)',
};

const CANONICAL_GRADE_ORDER = [
  'ม.1',
  'ม.2',
  'ม.3',
  'ม.4',
  'ม.5',
  'ม.6',
  'วิชา MS Word',
  'วิชา MS Excel',
  'วิชา MS PowerPoint',
];

const CANONICAL_SUBJECT_ORDER = [
  SUBJECT_DESIGN_TECH,
  SUBJECT_COMP_SCI,
  'การใช้งานโปรแกรมประมวลผลคำ (MS Word)',
  'การใช้งานโปรแกรมตารางคำนวณ (MS Excel)',
  'การใช้งานโปรแกรมนำเสนอ (MS PowerPoint)',
];

export function isStandardGrade(grade: string): boolean {
  return /^ม\.[1-6]$/.test((grade || '').trim());
}

export function getExamSubjects(
  exam: Pick<ExamCatalogRow, 'grade' | 'indicators'>
): string[] {
  const grade = (exam.grade || '').trim();
  if (!isStandardGrade(grade)) {
    return [STANDALONE_SUBJECT_LABELS[grade] || grade || 'ทั่วไป'];
  }

  const subjects: string[] = [];
  const indicators = exam.indicators || '';
  if (indicators.includes('ว 4.1')) subjects.push(SUBJECT_DESIGN_TECH);
  if (indicators.includes('ว 4.2')) subjects.push(SUBJECT_COMP_SCI);
  return subjects.length > 0 ? subjects : ['ทั่วไป'];
}

export function examMatchesSubject(
  exam: Pick<ExamCatalogRow, 'grade' | 'indicators'>,
  subjectFilter: string
): boolean {
  if (!subjectFilter || subjectFilter === 'ALL') return true;
  return getExamSubjects(exam).includes(subjectFilter);
}

export function getGradeGroupOptions(
  exams: Pick<ExamCatalogRow, 'grade'>[]
): string[] {
  const set = new Set<string>();
  for (const ex of exams) {
    const g = (ex.grade || '').trim();
    if (g) set.add(g);
  }
  return Array.from(set).sort((a, b) => {
    const ia = CANONICAL_GRADE_ORDER.indexOf(a);
    const ib = CANONICAL_GRADE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'th');
  });
}

export function getSubjectOptions(
  exams: Pick<ExamCatalogRow, 'grade' | 'indicators'>[]
): string[] {
  const set = new Set<string>();
  for (const ex of exams) {
    for (const s of getExamSubjects(ex)) {
      set.add(s);
    }
  }
  return Array.from(set).sort((a, b) => {
    const ia = CANONICAL_SUBJECT_ORDER.indexOf(a);
    const ib = CANONICAL_SUBJECT_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'th');
  });
}
