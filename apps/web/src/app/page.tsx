import FirebaseActionRedirect from "@/components/firebase-action-redirect";

const features = [
  { number: "01", title: "Digital library", detail: "Books, notes, subject packages and learning resources." },
  { number: "02", title: "Result alerts", detail: "Register for university result updates and notifications." },
  { number: "03", title: "Student account", detail: "One sign-in for your library access and student services." },
  { number: "04", title: "University updates", detail: "Notices and academic information in one dashboard." }
];

export default function HomePage() {
  return (
    <>
      <FirebaseActionRedirect />
      <main className="home-shell">
        <header className="topbar">
          <a className="brand" href="/" aria-label="PDUSU Library home"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a>
          <nav><a href="/library">Library</a><a href="/results">Result alerts</a><a className="button button-small" href="/login">Student login <span aria-hidden="true">↗</span></a></nav>
        </header>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow"><span className="status-dot" /> THE STUDENT PLATFORM</span>
            <h1>Everything for your university journey. <em>In one place.</em></h1>
            <p>Study resources, semester-wise learning material, result alerts and university updates — brought together for PDUSU students.</p>
            <div className="hero-actions"><a className="button button-primary" href="/login">Get started <span aria-hidden="true">→</span></a><a className="button button-quiet" href="/library">Explore library</a></div>
            <div className="hero-note"><span className="avatar-stack"><i>U</i><i>P</i><i>S</i></span><span>Built around your university and your semester.</span></div>
          </div>
          <div className="hero-art" aria-label="Student learning dashboard preview">
            <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
            <div className="dashboard-preview">
              <div className="preview-top"><span className="preview-logo">P.</span><span className="preview-pill">STUDENT SPACE</span><span className="preview-menu">•••</span></div>
              <div className="preview-greeting">YOUR LEARNING SPACE</div><div className="preview-title">Keep moving<br/><strong>forward.</strong></div>
              <div className="preview-progress"><div><span>Semester progress</span><b>On track</b></div><i><span /></i></div>
              <div className="preview-cards"><div><small>YOUR LIBRARY</small><b>Study material</b><span>↗</span></div><div><small>UNIVERSITY</small><b>Result updates</b><span>↗</span></div></div>
            </div>
            <div className="floating-note"><span className="floating-icon">✓</span><span><b>One student account</b><small>One connected platform</small></span></div>
            <div className="floating-tag">LEARN · TRACK · GROW</div>
          </div>
        </section>
        <section className="feature-section">
          <div className="section-intro"><span className="eyebrow">ONE CONNECTED PLATFORM</span><h2>Made for the way<br/>students learn.</h2></div>
          <div className="feature-grid">{features.map((feature) => <article className="feature-card" key={feature.number}><span>{feature.number}</span><h3>{feature.title}</h3><p>{feature.detail}</p><a href={feature.number === "01" ? "/library" : feature.number === "02" ? "/results" : "/login"} aria-label={"Explore " + feature.title}>↗</a></article>)}</div>
        </section>
        <footer className="footer"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><span>One platform. Your university journey.</span><span>© {new Date().getFullYear()} PDUSU-LIBRARY</span></footer>
      </main>
    </>
  );
}
