import type { ReactNode } from 'react';

export interface FormProps {
  children: ReactNode;
}
export interface SectionProps {
  title?: string;
  footer?: string;
  children: ReactNode;
}
export interface FieldRowProps {
  /** Shown while the field is empty. */
  placeholder: string;
  label: string;
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  keyboard?: 'default' | 'url' | 'number-pad' | 'decimal-pad';
  autoCapitalize?: 'none' | 'characters' | 'sentences';
  /** Shows the label beside the field, for values a placeholder would not identify. */
  labeled?: boolean;
  secure?: boolean;
  /** The keyboard's return key. */
  onSubmit?: () => void;
}
export interface ButtonRowProps {
  title: string;
  icon?: string;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}
export interface NavRowProps {
  title: string;
  onPress: () => void;
  /** Swiped to on iOS. */
  onRemove?: () => void;
}
export interface ToggleRowProps {
  title: string;
  value: boolean;
  onChange: (value: boolean) => void;
}
export interface PickerRowProps {
  title: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
  /** For options too long or many to sit side by side. iOS always shows a menu. */
  menu?: boolean;
}
export interface ItemRowProps {
  title: string;
  /** Swiped to on iOS. */
  onRemove: () => void;
}
export interface NoteRowProps {
  text: string;
  color?: string;
}
