import type { ReactNode } from "react";

export function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{subtitle && <p className="subtitle">{subtitle}</p>}{children}</section>;
}
