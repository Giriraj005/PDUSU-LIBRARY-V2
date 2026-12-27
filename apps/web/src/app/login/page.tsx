import LoginForm from "./login-form";

export default function LoginPage() {
  return (
    <main className="page-shell auth-page">
      <a className="back-link" href="/">← Back to home</a>
      <div className="auth-heading">
        <span className="eyebrow">PDUSU-LIBRARY V2</span>
        <h1>Your studies, in one place.</h1>
        <p>Sign in with your existing student account, or create an account using the current Firebase project.</p>
      </div>
      <LoginForm />
    </main>
  );
}
