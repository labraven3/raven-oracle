import Link from "next/link";
import { groups } from "./tools";
import styles from "@/components/navigation.module.css";

const stages = [
  ["Set the budget", "Founders set separate limits for guaranteed and first-come, first-served spots."],
  ["Agree on terms", "Managers request spots. The community confirms the terms before the founder reserves them."],
  ["Open registration", "Collectors check the rules, register and verify their wallet."],
  ["Check the outcome", "Participants can inspect draw receipts. Unused spots return to the project budget."],
];

export default async function CollabsPage({ searchParams }: {
  searchParams: Promise<{ role?: string | string[] }>;
}) {
  const { role } = await searchParams;
  const selected = groups.find(group => group.role === role) ?? groups[0];

  return (
    <main className={`re-page ${styles.hub}`}>
      <div className="re-wrap">
        <h1 className="re-display re-inner-title">Whitelist <em>collaborations</em></h1>
        <p className={styles.subtitle}>Choose your role to see the tools you need.</p>
        <nav aria-label="Collaboration navigation" className={styles.picker}>
          <div className={styles.roles}>
            {groups.map(group => (
              <Link key={group.href} href={group.href} scroll={false}
                aria-current={selected === group ? "page" : undefined}>
                {group.label}
              </Link>
            ))}
          </div>
          <div className={styles.tools} aria-live="polite">
            {selected.tools.map(tool => (
              <Link key={tool.href} href={tool.href}>
                <span><strong>{tool.label}</strong><small>{tool.description}</small></span>
                <span aria-hidden="true">↗</span>
              </Link>
            ))}
          </div>
        </nav>
        <p className={styles.notice}>Planning preview · Live whitelist distribution is disabled.</p>
        <details className={styles.guide}>
          <summary>How collaborations work</summary>
          <ol className="re-process">
            {stages.map(([title, description], i) => (
              <li key={title}><span>0{i + 1}</span><h3>{title}</h3><p>{description}</p></li>
            ))}
          </ol>
        </details>
      </div>
    </main>
  );
}
