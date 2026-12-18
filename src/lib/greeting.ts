import { cairoDateKey } from '@/lib/time';
import { WISDOM_365 } from '@/lib/wisdom';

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

const CATEGORY_EMOJI: Record<QuoteCategory, string> = { payday:'💰', nearPayday:'🌱', afterPayday:'⭐', endOfMonth:'🌙', weekend:'🌸', morning:'🌅', evening:'🌙', general:'✨' };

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
  // 365 حكمة، واحدة لكل يوم بالتناوب لحد ما يخلصوا كلهم
  const quote = WISDOM_365[Math.abs(dayIndex(dateKey)) % WISDOM_365.length];
  return { greeting, emoji, quote, quoteEmoji: CATEGORY_EMOJI[category], quoteCategory: category };
}
