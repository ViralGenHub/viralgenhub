import { useColorScheme } from 'react-native';

export type Palette = {
  background: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  danger: string;
};

const dark: Palette = {
  background: '#0b0b12',
  surface: '#16161f',
  border: '#2a2a38',
  text: '#f4f4f8',
  muted: '#9a9ab0',
  accent: '#8b6cff',
  onAccent: '#ffffff',
  danger: '#ff6b6b',
};

const light: Palette = {
  background: '#ffffff',
  surface: '#f3f3f8',
  border: '#dcdce6',
  text: '#14141c',
  muted: '#62627a',
  accent: '#6b46f0',
  onAccent: '#ffffff',
  danger: '#c62828',
};

export function usePalette(): Palette {
  return useColorScheme() === 'light' ? light : dark;
}

export const MIN_TAP = 44;
