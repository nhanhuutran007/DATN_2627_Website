/** Tiêu đề mục rủi ro do trình tạo chiến dịch chèn vào mô tả (xem `toPayload` trong CampaignWizard). */
const RISKS_HEADING = /<h3>\s*Rủi ro và phương án ứng phó\s*<\/h3>/i;

/**
 * Tách mục "Rủi ro và phương án ứng phó" khỏi câu chuyện để hiện riêng như mục "Risks and challenges" của
 * Kickstarter. Mục kéo dài tới tiêu đề `<h3>` kế tiếp hoặc hết mô tả; không có tiêu đề thì giữ nguyên.
 */
export function splitRisks(html: string): { story: string; risks: string | null } {
  const match = RISKS_HEADING.exec(html);
  if (!match) return { story: html, risks: null };
  const start = match.index;
  const afterHeading = start + match[0].length;
  const next = html.slice(afterHeading).search(/<h3[\s>]/i);
  const end = next === -1 ? html.length : afterHeading + next;
  const risks = html.slice(afterHeading, end).trim();
  if (!risks) return { story: html, risks: null };
  return { story: (html.slice(0, start) + html.slice(end)).trim(), risks };
}
