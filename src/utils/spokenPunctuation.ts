/**
 * 口语标点工具
 *
 * 目标：让用户「说什么标点才出什么标点」。
 * - 开启后，只有明确口述的标点词（中文「逗号」「句号」，英文 comma / period 等）
 *   才会转换成对应符号。
 * - 识别引擎（SenseVoice ITN）自动生成的标点、英文词间空格等一律移除。
 *
 * 实现方式：
 *   1) 先把口述标点词替换成私有区占位符（U+E000 起，不属于标点/空白，不会被清除）
 *   2) 再清除文本里所有剩余标点与空白（Unicode P 属性 + 空白）
 *   3) 最后把占位符还原成真实标点
 *
 * 这是纯函数，不依赖 Tauri / React，便于单独测试。
 */

interface SpokenRule {
  pattern: RegExp;
  mark: string;
}

// 规则顺序很关键：长词 / 复合词必须排在短词前面，否则「左引号」会先被「引号」吃掉。
const SPOKEN_RULES: SpokenRule[] = [
  // ---- 英文复合短语 ----
  { pattern: /\bexclamation\s*mark\b/gi, mark: '!' },
  { pattern: /\bquestion\s*mark\b/gi, mark: '?' },
  { pattern: /\bquotation\s*mark\b/gi, mark: '\u201C\u201D' },
  { pattern: /\bopen\s*parenthesis\b/gi, mark: '(' },
  { pattern: /\bclose\s*parenthesis\b/gi, mark: ')' },
  { pattern: /\bfull\s*stop\b/gi, mark: '.' },
  // ---- 中文复合词（长词优先）----
  { pattern: /感叹号|惊叹号/g, mark: '！' },
  { pattern: /省略号/g, mark: '……' },
  { pattern: /破折号/g, mark: '——' },
  { pattern: /左引号/g, mark: '\u201C' },
  { pattern: /右引号/g, mark: '\u201D' },
  { pattern: /左括号/g, mark: '（' },
  { pattern: /右括号/g, mark: '）' },
  { pattern: /引号/g, mark: '\u201C\u201D' },
  { pattern: /括号/g, mark: '（）' },
  { pattern: /逗号/g, mark: '，' },
  { pattern: /句号/g, mark: '。' },
  { pattern: /问号/g, mark: '？' },
  { pattern: /叹号/g, mark: '！' },
  { pattern: /顿号/g, mark: '、' },
  { pattern: /分号/g, mark: '；' },
  { pattern: /冒号/g, mark: '：' },
  // ---- 英文单词 ----
  { pattern: /\bcomma\b/gi, mark: ',' },
  { pattern: /\bperiod\b/gi, mark: '.' },
  { pattern: /\bsemicolon\b/gi, mark: ';' },
  { pattern: /\bcolon\b/gi, mark: ':' },
  { pattern: /\bdash\b/gi, mark: '\u2014' },
];

// 所有标点（Unicode P 属性）+ 空白（含全角空格、换行、制表符）
const AUTO_MARKS_RE = /[\p{P}\s]/gu;

const PLACEHOLDER_BASE = 0xE000;

/**
 * 将 ASR 识别文本按「口语决定标点」模式处理。
 * @param text 识别原文
 * @returns 只含用户口述标点的文本
 */
export function applySpokenPunctuation(text: string): string {
  if (!text) return text;

  const restored = new Map<number, string>();
  let result = text;

  SPOKEN_RULES.forEach((rule, index) => {
    const ph = String.fromCharCode(PLACEHOLDER_BASE + index);
    result = result.replace(rule.pattern, () => {
      restored.set(index, rule.mark);
      return ph;
    });
  });

  // 清除所有自动标点与空白；占位符位于 Unicode 私有区，不会被匹配
  result = result.replace(AUTO_MARKS_RE, '');

  SPOKEN_RULES.forEach((_, index) => {
    const mark = restored.get(index);
    if (mark !== undefined) {
      const ph = String.fromCharCode(PLACEHOLDER_BASE + index);
      result = result.split(ph).join(mark);
    }
  });

  return result;
}

export default applySpokenPunctuation;
