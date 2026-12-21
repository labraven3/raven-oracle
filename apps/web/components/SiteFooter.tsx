import Link from "next/link";
import RavenLogo from "./RavenLogo";
import styles from "./navigation.module.css";

export default function SiteFooter() {
  return (
    <footer className="ro-footer border-t">
      <div className={styles.footer}>
        <Link href="/" aria-label="Raven Oracle home"><RavenLogo compact /></Link>
        <div className={styles.footLinks}>
          <Link href="/how-it-works">How it works</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
        </div>
        <details className={styles.more}>
          <summary>More links</summary>
          <div className={styles.directory}>
            <div>
              <h3>Community</h3>
              <Link href="/collabs/marketplace">Marketplace</Link>
              <Link href="/alpha">Community submissions</Link>
              <a href="https://x.com/RavenOracle_" target="_blank" rel="noreferrer">Raven Oracle on X ↗</a>
            </div>
            <div>
              <h3>Creators</h3>
              <Link href="/dashboard/creator">Creator dashboard</Link>
              <Link href="/projects/new">Create a project</Link>
            </div>
            <div>
              <h3>Help</h3>
              <Link href="/docs">Documentation</Link>
              <Link href="/faq">FAQ</Link>
            </div>
            <div>
              <h3>Administration</h3>
              <Link href="/admin/login" prefetch={false}>Administrator login</Link>
              <Link href="/admin/collab-readiness" prefetch={false}>Readiness dashboard</Link>
            </div>
          </div>
        </details>
        <small>© {new Date().getFullYear()} Raven Oracle</small>
      </div>
    </footer>
  );
}
