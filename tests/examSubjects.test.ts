import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBJECT_COMP_SCI,
  SUBJECT_DESIGN_TECH,
  examMatchesSubject,
  getExamSubjects,
  getGradeGroupOptions,
  getSubjectOptions,
  isStandardGrade,
} from '../src/lib/examSubjects.ts';

const SAMPLE_EXAMS = [
  { id: 'M1_P01_PRE', grade: 'ม.1', indicators: 'ว 4.1 ม.1/1' },
  { id: 'M1_P02_PRE', grade: 'ม.1', indicators: 'ว 4.2 ม.1/1' },
  { id: 'P01_PRE', grade: 'ม.2', indicators: 'ว 4.1 ม.2/1, ว 4.2 ม.2/1' },
  { id: 'M3_MIDTERM', grade: 'ม.3', indicators: 'ว 4.1 ม.3/1, ว 4.2 ม.3/1' },
  { id: 'WORD_P01_PRE', grade: 'วิชา MS Word', indicators: 'MS Word แผน 1' },
  { id: 'EXCEL_P01_PRE', grade: 'วิชา MS Excel', indicators: 'MS Excel แผน 1' },
  { id: 'PPT_P01_PRE', grade: 'วิชา MS PowerPoint', indicators: 'MS PowerPoint แผน 1' },
  { id: 'CANVA_P01_PRE', grade: 'วิชา Canva', indicators: 'Canva แผน 1' },
];

describe('examSubjects helper', () => {
  it('distinguishes standard M.1-M.6 grades from standalone subjects', () => {
    assert.equal(isStandardGrade('ม.1'), true);
    assert.equal(isStandardGrade('ม.3'), true);
    assert.equal(isStandardGrade('วิชา MS Word'), false);
  });

  it('extracts single, dual, and standalone subjects cleanly', () => {
    assert.deepEqual(getExamSubjects(SAMPLE_EXAMS[0]), [SUBJECT_DESIGN_TECH]);
    assert.deepEqual(getExamSubjects(SAMPLE_EXAMS[1]), [SUBJECT_COMP_SCI]);
    assert.deepEqual(getExamSubjects(SAMPLE_EXAMS[2]), [SUBJECT_DESIGN_TECH, SUBJECT_COMP_SCI]);
    assert.deepEqual(getExamSubjects(SAMPLE_EXAMS[4]), ['การใช้งานโปรแกรมประมวลผลคำ (MS Word)']);
    assert.deepEqual(getExamSubjects(SAMPLE_EXAMS[7]), ['วิชา Canva']);
  });

  it('matches exams against subject filter including dual-subject exams', () => {
    assert.equal(examMatchesSubject(SAMPLE_EXAMS[2], 'ALL'), true);
    assert.equal(examMatchesSubject(SAMPLE_EXAMS[2], SUBJECT_DESIGN_TECH), true);
    assert.equal(examMatchesSubject(SAMPLE_EXAMS[2], SUBJECT_COMP_SCI), true);
    assert.equal(examMatchesSubject(SAMPLE_EXAMS[0], SUBJECT_COMP_SCI), false);
    assert.equal(examMatchesSubject(SAMPLE_EXAMS[5], 'การใช้งานโปรแกรมตารางคำนวณ (MS Excel)'), true);
  });

  it('orders grade groups and subject options cleanly including future subjects', () => {
    assert.deepEqual(getGradeGroupOptions(SAMPLE_EXAMS), [
      'ม.1',
      'ม.2',
      'ม.3',
      'วิชา MS Word',
      'วิชา MS Excel',
      'วิชา MS PowerPoint',
      'วิชา Canva',
    ]);
    assert.deepEqual(getSubjectOptions(SAMPLE_EXAMS), [
      SUBJECT_DESIGN_TECH,
      SUBJECT_COMP_SCI,
      'การใช้งานโปรแกรมประมวลผลคำ (MS Word)',
      'การใช้งานโปรแกรมตารางคำนวณ (MS Excel)',
      'การใช้งานโปรแกรมนำเสนอ (MS PowerPoint)',
      'วิชา Canva',
    ]);
  });
});
