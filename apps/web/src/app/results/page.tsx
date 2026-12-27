import ResultAlertForm from "./result-alert-form";

export default function ResultsPage() {
  return (
    <main className="page-shell auth-page">
      <a className="back-link" href="/dashboard">← Student dashboard</a>
      <section className="student-welcome"><span className="eyebrow">SHEKHAWATI UNIVERSITY · PDUSU</span><h1>Result alerts.</h1><p>Register once using the existing result-alert database and worker. You can check the registration status from the same student account.</p></section>
      <ResultAlertForm />
    </main>
  );
}
