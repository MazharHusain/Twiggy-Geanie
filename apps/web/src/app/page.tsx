import Link from "next/link";

export default function HomePage() {
  return (
    <section className="card">
      <h1 className="page-title">Twiggy Genie</h1>
      <p className="page-subtitle">
        Safe, guardrail-enforced AI food ordering with strict diet, allergen, budget, and confirmation checks.
      </p>
      <div className="hero-actions">
        <Link href="/chat" className="btn btn-primary">
          Open Genie Chat
        </Link>
        <Link href="/login" className="btn btn-secondary">
          Log in
        </Link>
        <Link href="/signup" className="btn btn-secondary">
          Create account
        </Link>
        <Link href="/profile" className="btn btn-secondary">
          Profile
        </Link>
        <Link href="/orders" className="btn btn-secondary">
          Orders
        </Link>
      </div>
    </section>
  );
}
