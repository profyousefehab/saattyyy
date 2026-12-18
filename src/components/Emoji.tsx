/**
 * إيموجي بشكل موحّد وحلو على كل الأجهزة (Twemoji SVG محلي، بيشتغل أوفلاين)
 * بدل شكل إيموجي أندرويد المختلف. على آيفون الشكل قريب من إيموجي آبل الملون.
 */
const FILES: Record<string, string> = {
  '☀️': '2600',
  '🌅': '1f305',
  '🌇': '1f307',
  '🌙': '1f319',
  '✨': '2728',
  '💪': '1f4aa',
  '🌱': '1f331',
  '🔥': '1f525',
  '⭐': '2b50',
  '☕': '2615',
  '🎯': '1f3af',
  '💡': '1f4a1',
  '🌸': '1f338',
  '🕊️': '1f54a',
  '🤲': '1f932',
  '🌞': '1f31e',
  '🌤️': '1f324',
  '🌿': '1f33f',
  '💰': '1f4b0',
  '🚀': '1f680',
};

interface EmojiProps {
  symbol: string;
  size?: number;
  className?: string;
}

export function Emoji({ symbol, size = 22, className = '' }: EmojiProps) {
  const file = FILES[symbol];
  if (!file) {
    return (
      <span
        aria-hidden="true"
        className={`inline-block leading-none ${className}`}
        style={{
          fontSize: size,
          fontFamily: '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif',
        }}
      >
        {symbol}
      </span>
    );
  }
  return (
    <img
      src={`/emoji/${file}.svg`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className={`inline-block shrink-0 select-none align-[-0.15em] drop-shadow-sm ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
