export interface HeaderItem {
  label: string;
  /** An SF Symbol name. */
  icon: string;
  onPress?: () => void;
  disabled?: boolean;
  menu?: { key: string; label: string; onPress: () => void }[];
}
