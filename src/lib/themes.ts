import { ReaderFont, ThemeId } from '../types/book';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  description: string;
  bg: string;
  panel: string;
  text: string;
  muted: string;
  accent: string;
  isDark: boolean;
}

export const THEMES: ThemePalette[] = [
  {
    id: 'warm-paper',
    name: 'Тёплая бумага',
    description: 'Дневной свет и кремовый лист',
    bg: '#F6F1E7',
    panel: '#ECE4D5',
    text: '#2C241E',
    muted: '#7A6C5D',
    accent: '#B05A36',
    isDark: false,
  },
  {
    id: 'parchment',
    name: 'Пергамент',
    description: 'Плотная состаренная бумага',
    bg: '#EDE1CC',
    panel: '#E2D3B8',
    text: '#34291F',
    muted: '#776552',
    accent: '#9B4A27',
    isDark: false,
  },
  {
    id: 'cozy-evening',
    name: 'Уютный вечер',
    description: 'Приглушённый свет настольной лампы',
    bg: '#1D1916',
    panel: '#27211D',
    text: '#DDD3C5',
    muted: '#928475',
    accent: '#CE7850',
    isDark: true,
  },
  {
    id: 'dark-chocolate',
    name: 'Тёмный шоколад',
    description: 'Глубокая ночная тишина',
    bg: '#14110F',
    panel: '#1E1A17',
    text: '#C4B9AB',
    muted: '#756A5F',
    accent: '#BD6D47',
    isDark: true,
  },
];

export interface ReaderFontOption {
  id: ReaderFont;
  name: string;
  hint: string;
  category: 'soft' | 'serif';
  cssFamily: string;
}

export const READER_FONTS: ReaderFontOption[] = [
  {
    id: 'nunito',
    name: 'Nunito',
    hint: 'Округлый, совсем мягкий',
    category: 'soft',
    cssFamily: "'Nunito', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'rubik',
    name: 'Rubik',
    hint: 'Скруглённые края',
    category: 'soft',
    cssFamily: "'Rubik', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'mulish',
    name: 'Mulish',
    hint: 'Плавный и открытый',
    category: 'soft',
    cssFamily: "'Mulish', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'ptsans',
    name: 'PT Sans',
    hint: 'Спокойный без засечек',
    category: 'soft',
    cssFamily: "'PT Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'inter',
    name: 'Inter',
    hint: 'Ровный экранный',
    category: 'soft',
    cssFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    id: 'vollkorn',
    name: 'Vollkorn',
    hint: 'Мягкие плавные засечки',
    category: 'soft',
    cssFamily: "'Vollkorn', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'literata',
    name: 'Literata',
    hint: 'Книжная антиква',
    category: 'serif',
    cssFamily: "'Literata', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'lora',
    name: 'Lora',
    hint: 'Каллиграфический',
    category: 'serif',
    cssFamily: "'Lora', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'ptserif',
    name: 'PT Serif',
    hint: 'Классика ПараТайп',
    category: 'serif',
    cssFamily: "'PT Serif', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'merriweather',
    name: 'Merriweather',
    hint: 'Контрастный',
    category: 'serif',
    cssFamily: "'Merriweather', Georgia, 'Times New Roman', serif",
  },
];

export function getFontCssFamily(font: ReaderFont): string {
  return READER_FONTS.find((f) => f.id === font)?.cssFamily ?? READER_FONTS[0].cssFamily;
}

export function applyThemeToDocument(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  document.documentElement.setAttribute('data-theme', theme.id);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.bg);
  }
}
