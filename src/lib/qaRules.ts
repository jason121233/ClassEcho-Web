/**
 * L1 规则判定：零成本、高召回、允许误报。
 *
 * 设计原则与 Android 版一致：宁可多送几条给 LLM，也不要把真问题漏在本地。
 * LLM 会在同一次调用里同时完成「是不是问题」和「给答案」两件事。
 */

const QUESTION_WORDS = [
  '吗', '呢', '什么', '为什么', '怎么', '怎样', '如何', '是否', '是不是',
  '能不能', '可不可以', '对不对', '有没有', '谁', '哪里', '哪儿', '多少',
  '几个', '请问', '大家想想', '思考一下', '有什么区别',
  '定义是什么', '举个例子', '听懂了吗', '听明白了吗', '有问题吗', '还有问题吗',
  '什么叫', '是什么意思', '解释一下', '请解释', '谁来说', '谁来回答',
  '回答一下', '选什么', '选哪个', '等于多少', '会了吗', '明白吗', '清楚吗',
  '行不行', '好不好', '对不对呢', '大家看', '想一想',
];

const ENGLISH_QUESTION =
  /\b(what|why|how|which|who|whom|whose|when|where|is it|are there|does|do you|did you|can you|could you|would you|should we|right|any questions|explain|define|what's|how do|why does|can anyone|anyone know)\b/i;

const ENGLISH_CONTENT_QUESTION =
  /\b(what|why|how|which|who|whom|whose|when|where|is it|are there|does|do you|did you|can you|could you|would you|should we|any questions|explain|define|what's|how do|why does|can anyone|anyone know)\b/i;

const ENDING_PARTICLES = ['吗', '呢', '么'];

/** 老师课堂上的“确认听懂 / 征求意见”口头禅：本身不是需要回答的问题。 */
const CHECK_PHRASES = [
  '听懂了吗', '听明白了吗', '明白了吗', '明白吗', '会了吗', '清楚吗', '对不对', '是不是',
  '好不好', '行不行', '有问题吗', '还有问题吗', '大家看', '想一想', '大家想想', '思考一下',
  '对吗', '是吗', '好吗', '可以吗', '没错吧', '记住没有', '记住了吗',
];

/** 真正指向“内容”的疑问词：命中其一才算一个值得花一次 LLM 调用的问题。 */
const CONTENT_QUESTION_WORDS = [
  '什么', '为什么', '为何', '怎么', '怎样', '如何', '是否', '能不能', '可不可以',
  '有没有', '谁', '哪里', '哪儿', '多少', '几个', '请问', '什么叫', '是什么意思',
  '解释一下', '请解释', '定义是什么', '举个例子', '有什么区别', '谁来说', '谁来回答',
  '回答一下', '选什么', '选哪个', '等于多少', '算一下', '求', '证明',
];

const MIN_AUTO_ANSWER_CHARS = 8;
const MAX_CHECK_PHRASE_CHARS = 16;

export interface RuleResult {
  isQuestion: boolean;
  hit: string | null;
}

export function classify(text: string): RuleResult {
  const clean = text.trim();
  if (clean.length < 6) return { isQuestion: false, hit: null };
  if (clean.includes('?') || clean.includes('？')) return { isQuestion: true, hit: '问号' };
  const word = QUESTION_WORDS.find((w) => clean.includes(w));
  if (word) return { isQuestion: true, hit: `词表:${word}` };
  if (ENDING_PARTICLES.some((p) => clean.endsWith(p))) return { isQuestion: true, hit: '句尾语气词' };
  if (ENGLISH_QUESTION.test(clean)) return { isQuestion: true, hit: '英文疑问词' };
  return { isQuestion: false, hit: null };
}

/**
 * 自动答题的准入门槛（比 classify 严格）。
 * 自动模式下每次误报都是一次真实的 LLM 调用，所以这里要把
 * “大家听懂了吗”“对不对”这类口头禅挡掉。
 */
export function isAutoAnswerable(text: string): boolean {
  const clean = text.trim();
  const body = clean.replace(/[?？!！。.,，\s]+$/g, '');
  if (body.length < MIN_AUTO_ANSWER_CHARS) return false;

  const hasContentWord = CONTENT_QUESTION_WORDS.some((w) => body.includes(w));
  if (!hasContentWord && CHECK_PHRASES.some((p) => body.includes(p)) && body.length <= MAX_CHECK_PHRASE_CHARS) {
    return false;
  }
  const hasQuestionMark = clean.includes('?') || clean.includes('？');
  const hasEnglish = ENGLISH_CONTENT_QUESTION.test(body);
  return hasContentWord || hasEnglish || hasQuestionMark;
}

/** 用于去重：去掉标点、空白、语气词后比较字符二元组相似度。 */
export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、；：""''（）()《》[\]{}]/g, '')
    .replace(/吗$/, '')
    .replace(/呢$/, '');
}

function bigrams(s: string): Set<string> {
  if (s.length < 2) return new Set([s]);
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2));
  return set;
}

export function similarQuestion(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 2 || b.length < 2) return false;
  const setA = bigrams(a);
  const setB = bigrams(b);
  let inter = 0;
  setA.forEach((g) => {
    if (setB.has(g)) inter += 1;
  });
  const union = setA.size + setB.size - inter;
  return union > 0 && inter / union >= 0.65;
}

/** 中文按字、英文按词估算长度，用于上下文裁剪。 */
export function textWeight(text: string): number {
  return text.length;
}
