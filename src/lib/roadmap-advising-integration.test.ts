import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parseStudyPlanHtml } from '@/lib/parsers/plan.parser';
import { generateGraduationRoadmap } from '@/lib/roadmap-engine';
import { validateCustomPlan } from '@/lib/roadmap-validator';
import type { AdvisingFullData } from '@/lib/schemas/advising.schema';

const MOCK_ADVISING_DATA: AdvisingFullData = {
  connected: true,
  student: {
    studentId: '120242222083',
    studentName: 'عباده سالم موسى الخمايسه',
    collegeCode: '22',
    majorCode: '2222',
    planYear: '2024',
  },
  totalRecommendedHours: 18,
  recommendedCourses: [
    {
      rank: 1,
      courseNumber: '2222362',
      courseName: 'مختبر الذكاء الإصطناعي',
      creditHours: 1,
      requirementType: 'إجباري تخصص',
      unlocksCount: 6,
      peerPassPct: 92,
      priorityScore: 274,
      priorityFormula: 'نفس أولوية المادة 2222261 (مختبر مرتبط بها)',
      isCoreMajor: true,
      linkedLabOf: '2222261',
    },
    {
      rank: 2,
      courseNumber: '0301131',
      courseName: 'مبادىء في الاحصاء والاحتمالات',
      creditHours: 3,
      requirementType: 'إجباري تخصص',
      unlocksCount: 0,
      peerPassPct: 26,
      priorityScore: 26,
      priorityFormula: '(0×15=0) + (26%=26)',
      isCoreMajor: false,
    },
    {
      rank: 3,
      courseNumber: '2222231',
      courseName: 'تمييز الانماط',
      creditHours: 3,
      requirementType: 'إجباري تخصص',
      unlocksCount: 0,
      peerPassPct: 3,
      priorityScore: 6,
      priorityFormula: '(0×15=0) + (3%×2=6) [من صميم التخصص]',
      isCoreMajor: true,
      conditionalPrereq: '2222364',
    },
  ],
  registeredCourses: [
    {
      courseNumber: '2222364',
      courseName: 'التعلم الآلي والعميق',
      creditHours: 3,
      requirementType: 'إجباري تخصص',
    },
  ],
  completedCourses: [
    { courseNumber: '2222261', courseName: 'مقدمة في الذكاء الاصطناعي', creditHours: 3 },
  ],
  graph: {
    nodes: [
      {
        id: 'S2222261',
        courseNumber: '2222261',
        courseName: 'مقدمة في الذكاء الاصطناعي',
        status: 'completed',
        tier: 1,
        prerequisites: [],
        unlocks: ['2222362', '2222364'],
        creditHours: 3,
      },
      {
        id: 'S2222362',
        courseNumber: '2222362',
        courseName: 'مختبر الذكاء الإصطناعي',
        status: 'eligible',
        tier: 2,
        prerequisites: ['2222261'],
        unlocks: [],
        priorityScore: 274,
        creditHours: 1,
        peerPassPct: 92,
      },
      {
        id: 'S2222364',
        courseNumber: '2222364',
        courseName: 'التعلم الآلي والعميق',
        status: 'registered',
        tier: 2,
        prerequisites: ['2222261'],
        unlocks: ['2222231'],
        creditHours: 3,
      },
      {
        id: 'S2222231',
        courseNumber: '2222231',
        courseName: 'تمييز الانماط',
        status: 'conditional',
        tier: 3,
        prerequisites: ['2222364'],
        unlocks: [],
        priorityScore: 6,
        creditHours: 3,
        peerPassPct: 3,
        conditionalPrereq: '2222364',
      },
    ],
    edges: [
      { from: '2222261', to: '2222362' },
      { from: '2222261', to: '2222364' },
      { from: '2222364', to: '2222231' },
    ],
    maxTier: 3,
  },
};

describe('Graduation Roadmap + Smart Advising Integration', () => {
  const fixturesDir = path.join(process.cwd(), 'fixtures/raw_pages');
  const planHtml = fs.readFileSync(path.join(fixturesDir, 'treeplan.html'), 'utf8');
  const planData = parseStudyPlanHtml(planHtml);

  it('prioritizes highest advising priority courses into the very first upcoming semester with rich metadata', () => {
    const roadmap = generateGraduationRoadmap(
      planData,
      { pace: 'balanced', includeSummer: true, maxRegularHours: 16, maxSummerHours: 9 },
      MOCK_ADVISING_DATA
    );

    expect(roadmap.advisingIntegrated).toBe(true);
    expect(roadmap.advisingStats?.topPriorityCourse?.courseNumber).toBe('2222362');
    expect(roadmap.advisingStats?.topPriorityCourse?.priorityScore).toBe(274);

    const futureSemesters = roadmap.semesters.filter((s) => !s.isCurrentSemester);
    expect(futureSemesters.length).toBeGreaterThan(0);

    const firstUpcoming = futureSemesters[0];
    const labCourse = firstUpcoming.courses.find((c) => c.courseNumber === '2222362');
    const statsCourse = firstUpcoming.courses.find((c) => c.courseNumber === '0301131');

    expect(labCourse).toBeDefined();
    expect(labCourse?.priorityScore).toBe(274);
    expect(labCourse?.advisingRank).toBe(1);
    expect(labCourse?.peerPassPct).toBe(92);
    expect(labCourse?.linkedLabOf).toBe('2222261');
    expect(firstUpcoming.courses[0].courseNumber).toBe('2222362');

    expect(statsCourse).toBeDefined();
    expect(statsCourse?.priorityScore).toBe(26);
    expect(statsCourse?.advisingRank).toBe(2);
  });

  it('validates advising priority alignment and suggests moving delayed high-priority courses forward', () => {
    const roadmap = generateGraduationRoadmap(planData, {}, MOCK_ADVISING_DATA);

    // الخطة الافتراضية يجب أن تجتاز فحص التوافق مع أولويات الإرشاد
    const validDefault = validateCustomPlan(planData, roadmap.semesters, MOCK_ADVISING_DATA);
    expect(validDefault.advisingIntegrated).toBe(true);
    expect(validDefault.checks.some((c) => c.id === 'advising_priority_ok' && c.status === 'pass')).toBe(true);

    // محاكاة تأخير مادة عالية الأولوية (2222362 - 274 نقطة) إلى الفصل الثاني القادم
    const futureSemesters = JSON.parse(
      JSON.stringify(roadmap.semesters.filter((s) => !s.isCurrentSemester))
    );
    expect(futureSemesters.length).toBeGreaterThanOrEqual(2);

    const labIdx = futureSemesters[0].courses.findIndex((c: any) => c.courseNumber === '2222362');
    expect(labIdx).toBeGreaterThanOrEqual(0);
    const [lab] = futureSemesters[0].courses.splice(labIdx, 1);
    futureSemesters[1].courses.push(lab);

    const delayedAudit = validateCustomPlan(planData, futureSemesters, MOCK_ADVISING_DATA);
    expect(
      delayedAudit.checks.some(
        (c) => c.id === 'advising_priority_delay_2222362' && c.status === 'warning'
      )
    ).toBe(true);
    expect(
      delayedAudit.suggestions.some(
        (s) =>
          s.id === 'sug_advising_priority_2222362' &&
          s.suggestedAction?.type === 'move_course' &&
          s.suggestedAction?.toSemesterIndex === 0
      )
    ).toBe(true);
  });

  it('enforces dynamic prerequisites from advisingData.graph even for courses outside the static AI catalog', () => {
    const customMajorPlan = {
      majorName: 'هندسة البرمجيات',
      planYear: '2024',
      totalHours: 132,
      completedHours: 120,
      remainingHours: 6,
      categories: [
        {
          categoryId: 'major',
          name: 'تخصص إجباري',
          requiredHours: 72,
          completedHours: 66,
          passedCoursesCount: 20,
          totalCoursesCount: 22,
          courses: [
            {
              courseNumber: '9999201',
              courseName: 'تصميم أنظمة متقدمة',
              creditHours: 3,
              prerequisite: '—',
              status: 'متبقية' as const,
              category: 'تخصص إجباري',
            },
            {
              courseNumber: '9999101',
              courseName: 'أساسيات تصميم الأنظمة',
              creditHours: 3,
              prerequisite: '—',
              status: 'متبقية' as const,
              category: 'تخصص إجباري',
            },
          ],
        },
      ],
      courses: [],
    };

    const customAdvising: AdvisingFullData = {
      connected: true,
      student: { studentId: '1', studentName: 'طالب', collegeCode: '22', majorCode: '2212', planYear: '2024' },
      totalRecommendedHours: 3,
      recommendedCourses: [
        {
          rank: 1,
          courseNumber: '9999101',
          courseName: 'أساسيات تصميم الأنظمة',
          creditHours: 3,
          requirementType: 'إجباري تخصص',
          unlocksCount: 1,
          peerPassPct: 80,
          priorityScore: 175,
          priorityFormula: '(1×15=15) + (80%×2=160)',
          isCoreMajor: true,
        },
      ],
      registeredCourses: [],
      completedCourses: [],
      graph: {
        nodes: [
          {
            id: 'S9999101',
            courseNumber: '9999101',
            courseName: 'أساسيات تصميم الأنظمة',
            status: 'eligible',
            tier: 0,
            prerequisites: [],
            unlocks: ['9999201'],
            priorityScore: 175,
            creditHours: 3,
          },
          {
            id: 'S9999201',
            courseNumber: '9999201',
            courseName: 'تصميم أنظمة متقدمة',
            status: 'blocked',
            tier: 1,
            prerequisites: ['9999101'],
            unlocks: [],
            creditHours: 3,
          },
        ],
        edges: [{ from: '9999101', to: '9999201' }],
        maxTier: 1,
      },
    };

    const roadmap = generateGraduationRoadmap(
      customMajorPlan,
      { pace: 'balanced', includeSummer: false, maxRegularHours: 16 },
      customAdvising
    );

    // يجب أن تُجدول 9999101 أولاً ثم 9999201 في فصل لاحق لأنها متطلب سابق لها من شجرة الإرشاد
    expect(roadmap.semesters.length).toBe(2);
    expect(roadmap.semesters[0].courses.map((c) => c.courseNumber)).toEqual(['9999101']);
    expect(roadmap.semesters[1].courses.map((c) => c.courseNumber)).toEqual(['9999201']);
  });
});
