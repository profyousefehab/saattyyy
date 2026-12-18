import { cairoDateKey } from '@/lib/time';

export interface GreetingInfo {
  greeting: string;
  emoji: string;
  quote: string;
  quoteEmoji: string;
  quoteCategory: QuoteCategory;
}

export type QuoteCategory =
  | 'payday'
  | 'nearPayday'
  | 'afterPayday'
  | 'endOfMonth'
  | 'weekend'
  | 'morning'
  | 'evening'
  | 'general';

interface Quote {
  text: string;
  emoji: string;
}

/**
 * أمثال شعبية مصرية معروفة محلية (من غير API، التطبيق بيشتغل أوفلاين)
 * متقسمة حسب السياق عشان الكلام يبقى لايق على اليوم فعلًا.
 */
const QUOTES: Record<QuoteCategory, Quote[]> = {
  payday: [
    { text: 'القرش الأبيض ينفع في اليوم الأسود', emoji: '💰' },
    { text: 'اللي يزرع يحصد', emoji: '🌱' },
    { text: 'من جد وجد ومن زرع حصد', emoji: '⭐' },
    { text: 'القناعة كنز لا يفنى', emoji: '💡' },
  ],
  nearPayday: [
    { text: 'الصبر مفتاح الفرج', emoji: '🌱' },
    { text: 'اصبري على الحصرم تاكليه عنب', emoji: '🌿' },
    { text: 'كل تأخيرة وفيها خيرة', emoji: '🕊️' },
    { text: 'دوام الحال من المحال', emoji: '🌸' },
  ],
  afterPayday: [
    { text: 'القرش الأبيض ينفع في اليوم الأسود', emoji: '💰' },
    { text: 'على قد لحافك مدي رجليكي', emoji: '🌙' },
    { text: 'اللي يحسب الحسابات في الهنا يبات', emoji: '🎯' },
    { text: 'القناعة كنز لا يفنى', emoji: '⭐' },
  ],
  endOfMonth: [
    { text: 'على قد لحافك مدي رجليكي', emoji: '🌙' },
    { text: 'الصبر مفتاح الفرج', emoji: '🌱' },
    { text: 'دوام الحال من المحال', emoji: '🌸' },
    { text: 'القرش الأبيض ينفع في اليوم الأسود', emoji: '💰' },
  ],
  weekend: [
    { text: 'العقل السليم في الجسم السليم', emoji: '🌿' },
    { text: 'الصحة تاج على رؤوس الأصحاء لا يراه إلا المرضى', emoji: '🌸' },
    { text: 'الوقت كالسيف إن لم تقطعيه قطعك', emoji: '🔥' },
    { text: 'خير الكلام ما قل ودل', emoji: '🕊️' },
  ],
  morning: [
    { text: 'الحركة بركة', emoji: '🚀' },
    { text: 'البركة في البكور', emoji: '🌅' },
    { text: 'الرزق يحب الخفية', emoji: '🤲' },
    { text: 'من جد وجد ومن زرع حصد', emoji: '⭐' },
  ],
  evening: [
    { text: 'اللي فات مات', emoji: '🌙' },
    { text: 'كل تأخيرة وفيها خيرة', emoji: '🕊️' },
    { text: 'الصبر مفتاح الفرج', emoji: '🌱' },
    { text: 'دوام الحال من المحال', emoji: '🌸' },
  ],
  general: [
    { text: 'الصبر مفتاح الفرج', emoji: '🌱' },
    { text: 'القرش الأبيض ينفع في اليوم الأسود', emoji: '💰' },
    { text: 'اللي يزرع يحصد', emoji: '🌿' },
    { text: 'من جد وجد ومن زرع حصد', emoji: '⭐' },
    { text: 'القناعة كنز لا يفنى', emoji: '💡' },
    { text: 'كل تأخيرة وفيها خيرة', emoji: '🕊️' },
    { text: 'الحركة بركة', emoji: '🚀' },
    { text: 'الرزق يحب الخفية', emoji: '🤲' },
    { text: 'دوام الحال من المحال', emoji: '🌸' },
    { text: 'إيد على إيد تساعد', emoji: '🤲' },
    { text: 'الوقت كالسيف إن لم تقطعيه قطعك', emoji: '🔥' },
    { text: 'العلم في الراس مش في الكراس', emoji: '💡' },
    { text: 'ما ضاع حق وراه مطالب', emoji: '⭐' },
    { text: 'اللي ما يعرفش الصقر يشويه', emoji: '✨' },
    { text: 'قيراط حظ ولا فدان شطارة', emoji: '✨' },
    { text: 'اصبري على الحصرم تاكليه عنب', emoji: '🌿' },
    { text: 'على قد لحافك مدي رجليكي', emoji: '🌙' },
    { text: 'اللي يحسب الحسابات في الهنا يبات', emoji: '🎯' },
  ],
};

function cairoHour(timestamp: number): number {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(timestamp);
  return Number(hour) % 24;
}

function dayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** أيام باقية لحد يوم القبض 25 (0 = النهاردة القبض) */
export function daysToPayday(dayOfMonth: number): number {
  if (dayOfMonth <= 25) return 25 - dayOfMonth;
  return -1; // بعد القبض، الدورة الجديدة بدأت
}

function pickCategory(day: number, daysInMonth: number, weekday: number, hour: number): QuoteCategory {
  const isWeekend = weekday === 5 || weekday === 6;
  if (day === 25) return 'payday';
  if (day >= 20 && day < 25) return 'nearPayday';
  if (day >= 26 && day <= 28) return 'afterPayday';
  if (day >= daysInMonth - 2) return 'endOfMonth';
  if (isWeekend) return 'weekend';
  if (hour >= 5 && hour < 15) return 'morning';
  if (hour >= 18 || hour < 5) return 'evening';
  return 'general';
}

export function getGreetingInfo(timestamp: number): GreetingInfo {
  const dateKey = cairoDateKey(timestamp);
  const hour = cairoHour(timestamp);
  const [y, m, d] = dateKey.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 5 = Friday
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isFriday = weekday === 5;
  const isWeekend = weekday === 5 || weekday === 6;

  let greeting: string;
  let emoji: string;
  if (isFriday && hour >= 5 && hour < 18) {
    greeting = 'جمعة مباركة';
    emoji = '🕊️';
  } else if (hour < 5) {
    greeting = 'لسه صاحية؟ ربنا يعينك';
    emoji = '🌙';
  } else if (hour < 8) {
    greeting = 'صباح الفل والياسمين';
    emoji = '🌅';
  } else if (hour < 12) {
    greeting = isWeekend ? 'صباح الخير، إجازة سعيدة' : 'صباح الخير';
    emoji = '☀️';
  } else if (hour < 15) {
    greeting = 'نهارك سعيد';
    emoji = '🌞';
  } else if (hour < 18) {
    greeting = 'مساء الخير';
    emoji = '🌤️';
  } else if (hour < 22) {
    greeting = 'مساء النور';
    emoji = '🌇';
  } else {
    greeting = 'مساء الهدوء';
    emoji = '🌙';
  }

  const category = pickCategory(d, daysInMonth, weekday, hour);
  const list = QUOTES[category];
  // كل يوم حكمة مختلفة من نفس السياق، وبتتغير كمان على مدار اليوم كل 6 ساعات
  const slot = Math.floor(hour / 6);
  const quote = list[Math.abs(dayIndex(dateKey) + slot) % list.length];
  return { greeting, emoji, quote: quote.text, quoteEmoji: quote.emoji, quoteCategory: category };
}
