export interface HeaderItem {
  label: string;
  /** An SF Symbol name. */
  icon: string;
  onPress?: () => void;
  menu?: { key: string; label: string; onPress: () => void }[];
}
