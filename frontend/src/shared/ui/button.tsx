import { Button as BaseButton } from "@base-ui/react/button";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./button.module.scss";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: "primary" | "ghost" | "dark" | "danger" | "icon";
};

export function Button({ children, variant = "primary", className, type = "button", ...props }: Props) {
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(" ");
  return (
    <BaseButton type={type} className={classes} {...props}>
      {children}
    </BaseButton>
  );
}
