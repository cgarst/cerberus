import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { IconProps } from './types';

type Glyph = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Android and web stand-ins for the SF Symbols the iOS app uses. */
const GLYPHS: Record<string, Glyph> = {
  'antenna.radiowaves.left.and.right': 'access-point',
  'arrow.clockwise': 'refresh',
  'arrow.down.circle': 'download-circle-outline',
  'arrow.up.circle.fill': 'arrow-up-circle',
  'arrow.uturn.backward': 'undo',
  'av.remote': 'remote',
  'backward.fill': 'rewind',
  'bolt.fill': 'flash',
  checkmark: 'check',
  'checkmark.circle.fill': 'check-circle',
  'checkmark.square.fill': 'checkbox-marked',
  'chevron.down': 'chevron-down',
  'chevron.left': 'chevron-left',
  'chevron.right': 'chevron-right',
  'chevron.up': 'chevron-up',
  computermouse: 'mouse',
  'cursorarrow.click': 'cursor-default-click',
  'cursorarrow.click.2': 'cursor-default-click-outline',
  display: 'monitor',
  'display.2': 'monitor-multiple',
  'exclamationmark.triangle.fill': 'alert',
  'forward.fill': 'fast-forward',
  'gamecontroller.fill': 'controller',
  gearshape: 'cog-outline',
  'hand.draw': 'gesture-swipe',
  house: 'home-outline',
  'info.circle': 'information-outline',
  'key.fill': 'key',
  keyboard: 'keyboard-outline',
  link: 'link-variant',
  'lock.fill': 'lock',
  'lock.open': 'lock-open-outline',
  macwindow: 'application-outline',
  'macwindow.on.rectangle': 'dock-window',
  magnifyingglass: 'magnify',
  'megaphone.fill': 'bullhorn',
  minus: 'minus',
  'moon.fill': 'weather-night',
  'moon.zzz.fill': 'power-sleep',
  'pause.fill': 'pause',
  'play.circle': 'play-circle-outline',
  'play.fill': 'play',
  plus: 'plus',
  power: 'power',
  'rectangle.on.rectangle': 'import',
  'rectangle.portrait.and.arrow.right': 'logout',
  'speaker.slash': 'volume-off',
  'speaker.wave.1': 'volume-low',
  'speaker.wave.3': 'volume-high',
  square: 'checkbox-blank-outline',
  star: 'star-outline',
  'square.and.arrow.down': 'file-import-outline',
  'square.and.arrow.up': 'file-export-outline',
  'square.grid.2x2.fill': 'view-grid',
  'square.on.square': 'card-multiple-outline',
  'stop.fill': 'stop',
  trash: 'trash-can-outline',
  'wrench.and.screwdriver': 'tools',
  xmark: 'close',
  'xmark.circle': 'close-circle-outline',
};

export function Icon({ name, size = 17, color, style }: IconProps) {
  return (
    <MaterialCommunityIcons
      name={GLYPHS[name] ?? 'help'}
      size={Math.round(size * 1.1)}
      color={color}
      style={style}
    />
  );
}
