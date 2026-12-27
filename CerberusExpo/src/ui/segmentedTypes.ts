export interface SegmentedProps {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  /** A menu on iOS, for too many options to sit side by side. */
  menu?: boolean;
}
