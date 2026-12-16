import React from 'react';
import Svg, { Path } from 'react-native-svg';

// Modern, smooth outline glyphs. Retro continues to use the original animated pixel family.
const paths: Record<string, string> = {
  'tab-transfers': 'M8 3v14m-4-4 4 4 4-4M16 21V7m-4 4 4-4 4 4',
  'tab-search': 'M20 20l-4.5-4.5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  'tab-feeds': 'M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M4 19.5h.01',
  'tab-settings': 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 2h4l.7 3 2.2 1.3 3-.9 2 3.5-2.2 2.1v2.6l2.2 2.1-2 3.5-3-.9-2.2 1.3-.7 3h-4l-.7-3-2.2-1.3-3 .9-2-3.5 2.2-2.1v-2.6L2.1 8.9l2-3.5 3 .9L9.3 5 10 2Z',
  'tab-assistant': 'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z',
  'tab-browse': 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM2 12h20M12 2c6 6 6 14 0 20M12 2c-6 6-6 14 0 20',
};
export function ModernTabIcon({name, color, size = 22}: {name: string; color: string; size?: number}) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={paths[name] ?? paths['tab-browse']} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
