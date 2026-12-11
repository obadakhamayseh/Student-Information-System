import { describe, it, expect } from 'vitest';
import {
  parseAdvisingHtml,
  parseAdvisingRoadmapHtml,
  combineAdvisingData,
} from '@/lib/parsers/advising.parser';
import { AdvisingClient } from '@/lib/upstream/advising.client';
import { UpstreamError } from '@/lib/upstream/client';

const SAMPLE_ADVISING_HTML = `
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<body>
  <div class="wrap">
    <div class="card">
      <h3>بيانات الطالب</h3>
      <div class="student-info">
        <div><span>الرقم الجامعي</span>120242222083</div>
        <div><span>الاسم</span>عباده سالم موسى الخمايسه</div>
        <div><span>الكلية</span>22</div>
        <div><span>التخصص</span>2222</div>
        <div><span>رقم الخطة الدراسية</span>2024</div>
      </div>
    </div>

    <div class="card">
      <h3>المواد الموصى بتسجيلها للفصل القادم (مرتبة حسب الأولوية)</h3>
      <table>
        <tr>
          <th>#</th>
          <th>رقم المادة</th>
          <th>اسم المادة</th>
          <th>الساعات</th>
          <th>نوع المتطلب</th>
          <th>تفتح مواد أخرى</th>
          <th>% الزملاء الناجحين فيها</th>
          <th>نقاط الأولوية (وطريقة حسابها)</th>
        </tr>
        <tr>
          <td>1</td>
          <td>2222362</td>
          <td>مختبر الذكاء الإصطناعي</td>
          <td>1</td>
          <td><span class="badge badge-ok">إجباري تخصص</span></td>
          <td>6 مادة</td>
          <td>92%</td>
          <td><strong>274</strong><br><span>نفس أولوية المادة 2222261 (مختبر مرتبط بها)</span></td>
        </tr>
        <tr>
          <td>2</td>
          <td>2222231</td>
          <td>تمييز الانماط<br><span class="badge badge-conditional">مشروط بالنجاح في 2222364</span></td>
          <td>3</td>
          <td><span class="badge badge-ok">إجباري تخصص</span></td>
          <td>0 مادة</td>
          <td>3%</td>
          <td><strong>6</strong><br><span>(0×15=0) + (3%×2=6) [من صميم التخصص]</span></td>
        </tr>
        <tr class="row-registered">
          <td>—</td>
          <td>2222364</td>
          <td>التعلم الآلي والعميق <span class="badge badge-registered">مسجل حالياً</span></td>
          <td>3</td>
          <td><span class="badge badge-ok">إجباري تخصص</span></td>
          <td colspan="3">تُعامَل كأنها ناجحة لأغراض التخطيط، وتفتح المواد المعتمدة عليها للفصل القادم</td>
        </tr>
      </table>
      <p class="hours-total">إجمالي الساعات الموصى بها للفصل القادم: 4</p>
    </div>

    <div class="card">
      <h3>مواد مكتملة (تم اجتيازها)</h3>
      <table>
        <tr>
          <th>رقم المادة</th>
          <th>اسم المادة</th>
          <th>الساعات</th>
        </tr>
        <tr>
          <td>2211121</td>
          <td>مقدمة في البرمجة</td>
          <td>3</td>
        </tr>
        <tr>
          <td>2222261</td>
          <td>مقدمة في الذكاء الاصطناعي</td>
          <td>3</td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>
`;

const SAMPLE_ROADMAP_HTML = `
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<body>
  <div class="card">
    <h3>المخطط الهرمي لمراحل خطة الطالب</h3>
    <div class="roadmap-scroll">
      <pre class="mermaid">
flowchart TD
  S2211121["مقدمة في البرمجة (2211121)"]:::completed
  S2222261["مقدمة في الذكاء الاصطناعي (2222261)"]:::completed
  S2222362["مختبر الذكاء الإصطناعي (2222362)"]:::eligible
  S2222364["التعلم الآلي والعميق (2222364)"]:::registered
  S2222231["تمييز الانماط (2222231)"]:::conditional
  S2222492["مشروع تخرج 2 (2222492)"]:::blocked
  S2211121 --> S2222261
  S2222261 --> S2222362
  S2222261 --> S2222364
  S2222364 --> S2222231
  classDef completed fill:#e3f6e3
      </pre>
    </div>
  </div>
</body>
</html>
`;

describe('Advising Portal Parser & Client', () => {
  it('parses advising.php student info, priority scores, linked labs, conditional prereqs, registered, and completed courses', () => {
    const parsed = parseAdvisingHtml(SAMPLE_ADVISING_HTML);

    expect(parsed.student.studentId).toBe('120242222083');
    expect(parsed.student.collegeCode).toBe('22');
    expect(parsed.student.majorCode).toBe('2222');
    expect(parsed.student.planYear).toBe('2024');
    expect(parsed.totalRecommendedHours).toBe(4);

    expect(parsed.recommendedCourses.length).toBe(2);
    expect(parsed.recommendedCourses[0]).toMatchObject({
      rank: 1,
      courseNumber: '2222362',
      courseName: 'مختبر الذكاء الإصطناعي',
      creditHours: 1,
      unlocksCount: 6,
      peerPassPct: 92,
      priorityScore: 274,
      linkedLabOf: '2222261',
    });

    expect(parsed.recommendedCourses[1]).toMatchObject({
      rank: 2,
      courseNumber: '2222231',
      courseName: 'تمييز الانماط',
      conditionalPrereq: '2222364',
      isCoreMajor: true,
      priorityScore: 6,
    });

    expect(parsed.registeredCourses.length).toBe(1);
    expect(parsed.registeredCourses[0]).toMatchObject({
      courseNumber: '2222364',
      courseName: 'التعلم الآلي والعميق',
      creditHours: 3,
    });

    expect(parsed.completedCourses.length).toBe(2);
    expect(parsed.completedCourses[0].courseNumber).toBe('2211121');
  });

  it('parses roadmap.php Mermaid DAG and computes topological tiers and adjacency lists', () => {
    const graph = parseAdvisingRoadmapHtml(SAMPLE_ROADMAP_HTML);

    expect(graph.nodes.length).toBe(6);
    expect(graph.edges.length).toBe(4);
    expect(graph.maxTier).toBe(3);

    const intro = graph.nodes.find((n) => n.courseNumber === '2211121');
    const ai = graph.nodes.find((n) => n.courseNumber === '2222261');
    const ml = graph.nodes.find((n) => n.courseNumber === '2222364');
    const pattern = graph.nodes.find((n) => n.courseNumber === '2222231');

    expect(intro?.tier).toBe(0);
    expect(intro?.unlocks).toEqual(['2222261']);
    expect(ai?.tier).toBe(1);
    expect(ai?.prerequisites).toEqual(['2211121']);
    expect(ai?.unlocks).toEqual(['2222362', '2222364']);
    expect(ml?.tier).toBe(2);
    expect(ml?.status).toBe('registered');
    expect(pattern?.tier).toBe(3);
    expect(pattern?.status).toBe('conditional');
    expect(pattern?.prerequisites).toEqual(['2222364']);
  });

  it('combines advising.php and roadmap.php into unified validated payload', () => {
    const combined = combineAdvisingData(SAMPLE_ADVISING_HTML, SAMPLE_ROADMAP_HTML);

    expect(combined.connected).toBe(true);
    const labNode = combined.graph.nodes.find((n) => n.courseNumber === '2222362');
    expect(labNode?.priorityScore).toBe(274);
    expect(labNode?.creditHours).toBe(1);
    expect(labNode?.peerPassPct).toBe(92);

    const condNode = combined.graph.nodes.find((n) => n.courseNumber === '2222231');
    expect(condNode?.conditionalPrereq).toBe('2222364');
  });

  it('blocks SSRF and path traversal in AdvisingClient.fetchPage', async () => {
    await expect(
      AdvisingClient.fetchPage('../secret.php', 'PHPSESSID=1')
    ).rejects.toThrow(UpstreamError);

    await expect(
      AdvisingClient.fetchPage('https://evil.example.com/advising.php', 'PHPSESSID=1')
    ).rejects.toThrow(UpstreamError);
  });
});
