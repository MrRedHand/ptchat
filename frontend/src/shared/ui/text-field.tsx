import { Input as BaseInput } from "@base-ui/react/input";
import type { InputHTMLAttributes } from "react";
import styles from "./field.module.scss";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
};

export function TextField({ label, id, ...props }: Props) {
  const inputId = id ?? props.name;
  return (
    <label className={styles.field} htmlFor={inputId}>
      <span>{label}</span>
      <BaseInput id={inputId} className={styles.input} {...props} />
    </label>
  );
}
