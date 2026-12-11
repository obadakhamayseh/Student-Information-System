import * as cheerio from 'cheerio';
import {
  AdvisingFullData,
  AdvisingFullDataSchema,
  AdvisingStudentInfo,
  AdvisingRecommendedCourse,
  AdvisingRegisteredCourse,
  AdvisingCompletedCourse,
  AdvisingGraphNode,
  AdvisingGraphEdge,
  AdvisingNodeStatus,
} from '@/lib/schemas/advising.schema';
import { cleanHtmlText } from '@/lib/parsers/table-utils';

export interface ParsedAdvisingPage {
  student: AdvisingStudentInfo;
  totalRecommendedHours: number;
  recommendedCourses: AdvisingRecommendedCourse[];
  registeredCourses: AdvisingRegisteredCourse[];
  completedCourses: AdvisingCompletedCourse[];
}

export interface ParsedAdvisingGraph {
  nodes: AdvisingGraphNode[];
  edges: AdvisingGraphEdge[];
  maxTier: number;
}

/**
 * تحليل صفحة advising.php:
 * - بطاقة بيانات الطالب
 * - جدول المواد الموصى بها (مع نقاط الأولوية، عدد المواد المفتوحة، % نجاح الزملاء، الإتاحة المشروطة، المختبرات المرتبطة)
 * - صفوف المواد المسجلة حالياً (tr.row-registered)
 * - جدول المواد المكتملة
 */
export function parseAdvisingHtml(html: string): ParsedAdvisingPage {
  const $ = cheerio.load(html);

  const student: AdvisingStudentInfo = {
    studentId: '',
    studentName: '',
    collegeCode: '',
    majorCode: '',
    planYear: '',
  };

  // 1. بطاقة بيانات الطالب (.student-info > div)
  $('.student-info > div').each((_, el) => {
    const clone = $(el).clone();
    const label = cleanHtmlText(clone.find('span').first().text());
    clone.find('span').remove();
    const val = cleanHtmlText(clone.text());

    if (label.includes('الرقم الجامعي')) student.studentId = val;
    else if (label.includes('الاسم')) student.studentName = val;
    else if (label.includes('الكلية')) student.collegeCode = val;
    else if (label.includes('التخصص')) student.majorCode = val;
    else if (label.includes('الخطة')) student.planYear = val;
  });

  const recommendedCourses: AdvisingRecommendedCourse[] = [];
  const registeredCourses: AdvisingRegisteredCourse[] = [];
  const completedCourses: AdvisingCompletedCourse[] = [];

  // 2. تحليل الجداول حسب عناوينها أو بطاقاتها
  $('.card').each((_, card) => {
    const heading = cleanHtmlText($(card).find('h3').first().text());
    const table = $(card).find('table').first();
    if (!table.length) return;

    const isRecommendedCard =
      heading.includes('الموصى') ||
      heading.includes('الأولوية') ||
      table.find('th').length >= 6;

    const isCompletedCard =
      heading.includes('مكتملة') ||
      heading.includes('اجتيازها') ||
      (!isRecommendedCard && table.find('th').length === 3);

    if (isRecommendedCard) {
      table.find('tr').each((__, tr) => {
        const tds = $(tr).find('td');
        if (tds.length < 5) return;

        // صف مادة مسجلة حالياً
        if ($(tr).hasClass('row-registered') || $(tr).find('.badge-registered').length > 0) {
          const code = cleanHtmlText($(tds[1]).text());
          const nameCell = $(tds[2]).clone();
          nameCell.find('.badge').remove();
          const courseName = cleanHtmlText(nameCell.text());
          const creditHours = parseInt(cleanHtmlText($(tds[3]).text()), 10) || 0;
          const requirementType = cleanHtmlText($(tds[4]).text());

          if (code && courseName) {
            registeredCourses.push({
              courseNumber: code,
              courseName,
              creditHours,
              requirementType,
            });
          }
          return;
        }

        // صف مادة موصى بها
        if (tds.length >= 8) {
          const rank = parseInt(cleanHtmlText($(tds[0]).text()), 10) || recommendedCourses.length + 1;
          const code = cleanHtmlText($(tds[1]).text());

          const nameCell = $(tds[2]).clone();
          const conditionalBadgeText = cleanHtmlText(nameCell.find('.badge-conditional').text());
          const condMatch = conditionalBadgeText.match(/(\d{5,8})/);
          const conditionalPrereq = condMatch ? condMatch[1] : undefined;
          nameCell.find('.badge').remove();
          const courseName = cleanHtmlText(nameCell.text());

          const creditHours = parseInt(cleanHtmlText($(tds[3]).text()), 10) || 0;
          const requirementType = cleanHtmlText($(tds[4]).text()) || 'إجباري تخصص';

          const unlocksRaw = cleanHtmlText($(tds[5]).text());
          const unlocksMatch = unlocksRaw.match(/(\d+)/);
          const unlocksCount = unlocksMatch ? parseInt(unlocksMatch[1], 10) : 0;

          const peerRaw = cleanHtmlText($(tds[6]).text());
          const peerMatch = peerRaw.match(/(\d+)/);
          const peerPassPct = peerMatch ? parseInt(peerMatch[1], 10) : 0;

          const scoreCell = $(tds[7]);
          const strongText = cleanHtmlText(scoreCell.find('strong').first().text());
          const priorityScore =
            parseInt(strongText, 10) ||
            parseInt(cleanHtmlText(scoreCell.text()).match(/\d+/)?.[0] || '0', 10) ||
            0;

          const formulaSpan = cleanHtmlText(scoreCell.find('span').first().text());
          const isCoreMajor = formulaSpan.includes('صميم التخصص');
          const linkedLabMatch = formulaSpan.match(/المادة\s+(\d{5,8})/);
          const linkedLabOf = linkedLabMatch ? linkedLabMatch[1] : undefined;

          if (code && courseName) {
            recommendedCourses.push({
              rank,
              courseNumber: code,
              courseName,
              creditHours,
              requirementType,
              unlocksCount,
              peerPassPct,
              priorityScore,
              priorityFormula: formulaSpan,
              isCoreMajor,
              conditionalPrereq,
              linkedLabOf,
            });
          }
        }
      });
    } else if (isCompletedCard) {
      table.find('tr').each((__, tr) => {
        const tds = $(tr).find('td');
        if (tds.length < 3) return;
        const code = cleanHtmlText($(tds[0]).text());
        const courseName = cleanHtmlText($(tds[1]).text());
        const creditHours = parseInt(cleanHtmlText($(tds[2]).text()), 10) || 0;
        if (code && courseName) {
          completedCourses.push({
            courseNumber: code,
            courseName,
            creditHours,
          });
        }
      });
    }
  });

  // 3. إجمالي الساعات الموصى بها
  const hoursTotalText = cleanHtmlText($('.hours-total').first().text());
  const hoursMatch = hoursTotalText.match(/(\d+)/);
  const totalRecommendedHours = hoursMatch
    ? parseInt(hoursMatch[1], 10)
    : recommendedCourses.reduce((sum, c) => sum + c.creditHours, 0);

  return {
    student,
    totalRecommendedHours,
    recommendedCourses,
    registeredCourses,
    completedCourses,
  };
}

/**
 * تحليل شجرة المتطلبات الهرمية من roadmap.php (بنية Mermaid DAG)
 * يستخرج جميع العُقد والروابط ويحسب المراحل الطوبولوجية (Tiers) تلقائياً
 */
export function parseAdvisingRoadmapHtml(html: string): ParsedAdvisingGraph {
  const $ = cheerio.load(html);
  const mermaidRaw = $('pre.mermaid').first().text() || '';

  const nodeMap = new Map<string, AdvisingGraphNode>();
  const edges: AdvisingGraphEdge[] = [];

  const nodeRegex =
    /^\s*S([A-Za-z0-9]+)\["(.+?)\s*\(([A-Za-z0-9]+)\)"\]:::(completed|registered|eligible|conditional|blocked)\s*$/;
  const edgeRegex = /^\s*S([A-Za-z0-9]+)\s*-->\s*S([A-Za-z0-9]+)\s*$/;

  const lines = mermaidRaw.split(/\r?\n/);
  for (const line of lines) {
    const nodeMatch = line.match(nodeRegex);
    if (nodeMatch) {
      const [, idCode, courseName, displayCode, status] = nodeMatch;
      const code = displayCode || idCode;
      nodeMap.set(code, {
        id: `S${code}`,
        courseNumber: code,
        courseName: cleanHtmlText(courseName),
        status: status as AdvisingNodeStatus,
        tier: 0,
        prerequisites: [],
        unlocks: [],
      });
      continue;
    }

    const edgeMatch = line.match(edgeRegex);
    if (edgeMatch) {
      const [, fromCode, toCode] = edgeMatch;
      edges.push({ from: fromCode, to: toCode });
    }
  }

  // ربط المتطلبات السابقة واللاحقة
  for (const edge of edges) {
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    if (fromNode && !fromNode.unlocks.includes(edge.to)) {
      fromNode.unlocks.push(edge.to);
    }
    if (toNode && !toNode.prerequisites.includes(edge.from)) {
      toNode.prerequisites.push(edge.from);
    }
  }

  // حساب المراحل الطوبولوجية (Longest Path Tiering) مع حماية من الدورات
  const nodes = Array.from(nodeMap.values());
  const maxIterations = Math.max(1, nodes.length);
  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;
    for (const edge of edges) {
      const fromNode = nodeMap.get(edge.from);
      const toNode = nodeMap.get(edge.to);
      if (fromNode && toNode && toNode.tier < fromNode.tier + 1) {
        toNode.tier = fromNode.tier + 1;
        changed = true;
      }
    }
    if (!changed) break;
  }

  let maxTier = 0;
  for (const n of nodes) {
    if (n.tier > maxTier) maxTier = n.tier;
  }

  return { nodes, edges, maxTier };
}

/**
 * دمج بيانات advising.php و roadmap.php في نموذج موحّد متحقق منه بـ Zod
 */
export function combineAdvisingData(advisingHtml: string, roadmapHtml: string): AdvisingFullData {
  const advising = parseAdvisingHtml(advisingHtml);
  const graph = parseAdvisingRoadmapHtml(roadmapHtml);

  const recByCode = new Map(advising.recommendedCourses.map((c) => [c.courseNumber, c]));
  const regByCode = new Map(advising.registeredCourses.map((c) => [c.courseNumber, c]));
  const compByCode = new Map(advising.completedCourses.map((c) => [c.courseNumber, c]));

  const enrichedNodes = graph.nodes.map((node) => {
    const rec = recByCode.get(node.courseNumber);
    const reg = regByCode.get(node.courseNumber);
    const comp = compByCode.get(node.courseNumber);
    return {
      ...node,
      priorityScore: rec?.priorityScore,
      peerPassPct: rec?.peerPassPct,
      conditionalPrereq: rec?.conditionalPrereq,
      creditHours: rec?.creditHours ?? reg?.creditHours ?? comp?.creditHours,
    };
  });

  return AdvisingFullDataSchema.parse({
    connected: true,
    student: advising.student,
    totalRecommendedHours: advising.totalRecommendedHours,
    recommendedCourses: advising.recommendedCourses,
    registeredCourses: advising.registeredCourses,
    completedCourses: advising.completedCourses,
    graph: {
      nodes: enrichedNodes,
      edges: graph.edges,
      maxTier: graph.maxTier,
    },
  });
}
