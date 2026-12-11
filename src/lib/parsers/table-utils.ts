import type { CheerioAPI } from 'cheerio';

export function cleanHtmlText(text: string): string {
  return (text || '')
    .replace(/\s+/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

/**
 * يقرأ رؤوس الجدول (<thead> أو أول <tr>) ويبني خريطة ديناميكية تربط أسماء الحقول برقم العمود الفعلي.
 * يضمن استمرار دقة التحليل حتى لو غيّرت الجامعة ترتيب الأعمدة أو أضافت عموداً جديداً.
 */
export function buildHeaderColumnMap<K extends string>(
  $: CheerioAPI,
  tableEl: any,
  matchers: Record<K, string[]>
): Partial<Record<K, number>> {
  const headerRow = $(tableEl).find('thead tr').first().length
    ? $(tableEl).find('thead tr').first()
    : $(tableEl).find('tr').first();

  const headers = headerRow
    .find('th, td')
    .map((_, cell) => cleanHtmlText($(cell).text()))
    .get();

  const map: Partial<Record<K, number>> = {};
  const usedIndices = new Set<number>();

  (Object.keys(matchers) as K[]).forEach((field) => {
    const keywords = matchers[field];
    // البحث بالأولوية حسب ترتيب الكلمات المفتاحية (الأكثر تحديداً أولاً) مع تجنب تكرار نفس العمود
    for (const kw of keywords) {
      const idx = headers.findIndex((h, i) => !usedIndices.has(i) && h.includes(kw));
      if (idx !== -1) {
        map[field] = idx;
        usedIndices.add(idx);
        break;
      }
    }
  });

  return map;
}

/**
 * استنتاج الفصل الدراسي الحالي تلقائياً من آخر فصل مرصود في كشف العلامات
 */
export function inferNextSemesterName(lastSemesterName?: string): string {
  if (!lastSemesterName) return 'الفصل الحالي';
  const yearMatch = lastSemesterName.match(/(\d{4})\s*\/\s*(\d{4})/);
  if (!yearMatch) return 'الفصل الحالي';

  const startYear = parseInt(yearMatch[1], 10);
  const endYear = parseInt(yearMatch[2], 10);

  if (lastSemesterName.includes('صيف')) {
    return `الفصل الأول ${endYear}/${endYear + 1}`;
  }
  if (lastSemesterName.includes('أول') || lastSemesterName.includes('الأول')) {
    return `الفصل الثاني ${startYear}/${endYear}`;
  }
  if (lastSemesterName.includes('ثاني') || lastSemesterName.includes('الثاني')) {
    return `الفصل الصيفي ${startYear}/${endYear}`;
  }
  return 'الفصل الحالي';
}
