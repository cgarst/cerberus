export interface PasswordRequest {
  title: string;
  submit: (password: string) => void;
}
