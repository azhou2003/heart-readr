import Image from "next/image";
import Walkthrough from "./walkthrough";

const repository = "https://github.com/azhou2003/heart-readr";
const version = "0.1.4";
const release = `${repository}/releases/tag/v${version}`;
const downloads = `${repository}/releases/download/v${version}`;

function Brand({ size }: { size: number }) {
  return (
    <a className="brand" href="#top">
      <Image src="/heartreader-icon.png" width={size} height={size} alt="" /> HeartReadr
    </a>
  );
}

export default function Home() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="wrap header-inner">
          <Brand size={35} />
          <nav aria-label="Main navigation">
            <a href="#walkthrough">Walkthrough</a>
            <a href="#install">Install</a>
            <a href="#faq">FAQ</a>
          </nav>
          <a className="github" href={repository} aria-label="HeartReadr on GitHub">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
              <path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.69.08-.69 1.13.08 1.73 1.16 1.73 1.16 1 1.72 2.64 1.22 3.28.94.1-.73.39-1.22.72-1.5-2.5-.28-5.13-1.25-5.13-5.56 0-1.23.44-2.24 1.16-3.03-.12-.28-.5-1.43.11-2.98 0 0 .95-.3 3.09 1.16a10.75 10.75 0 0 1 5.63 0c2.15-1.46 3.09-1.16 3.09-1.16.61 1.55.23 2.7.11 2.98.72.79 1.16 1.8 1.16 3.03 0 4.32-2.63 5.28-5.14 5.56.4.35.77 1.03.77 2.08v3.08c0 .3.2.65.77.54A11.25 11.25 0 0 0 12 .75Z" />
            </svg>
          </a>
        </div>
      </header>
      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="wrap hero-layout">
            <div className="hero-copy">
              <h1 id="hero-title">From Video<br /><em>to Data</em></h1>
              <p className="lede">Extract numeric readings from a recording and save them as a timestamped CSV.</p>
              <div className="actions">
                <a className="button primary" href="#install">Get HeartReadr <span aria-hidden="true">↓</span></a>
                <a className="button secondary" href="#walkthrough">See how it works <span aria-hidden="true">↘</span></a>
              </div>
              <p className="byline">An App by Anjie Zhou</p>
            </div>
            <figure className="hero-art">
              <Image src="/previews/select.webp" width={1488} height={1008} preload
                sizes="(max-width: 760px) calc(100vw - 36px), (max-width: 1252px) 55vw, 660px"
                alt="HeartReadr with two numeric displays selected in a sample video." />
            </figure>
          </div>
        </section>

        <section id="walkthrough" className="section walkthrough">
          <Walkthrough />
        </section>

        <section id="install" className="section">
          <div className="wrap">
            <div className="section-heading">
              <p className="kicker">Install</p>
              <h2>Get HeartReadr.</h2>
              <p>Download v{version} for your desktop. Python and the OCR runtime are included; the first OCR run downloads the model.</p>
            </div>
            <div className="install-grid">
              <article className="install-card">
                <p className="kicker">Apple silicon · macOS 15+</p>
                <h3>macOS</h3>
                <ol><li>Download and open the DMG.</li><li>Copy the entire <strong>HeartReadr</strong> folder to a location you can write to, such as Applications in your home folder.</li><li>Open <strong>HeartReadr.app</strong> from the copied folder.</li></ol>
                <a className="button primary" href={`${downloads}/HeartReadr-${version}-macos-arm64.dmg`}>Download DMG <span aria-hidden="true">↓</span></a>
              </article>
              <article className="install-card">
                <p className="kicker">x64 · Windows 10 &amp; 11</p>
                <h3>Windows</h3>
                <ol><li>Download and run the x64 setup file.</li><li>Follow the setup prompts. HeartReadr installs for the current user.</li><li>Open <strong>HeartReadr</strong> from Start.</li></ol>
                <a className="button primary" href={`${downloads}/HeartReadr-${version}-windows-x64-setup.exe`}>Download setup <span aria-hidden="true">↓</span></a>
              </article>
              <p className="release-note">v{version} may show an OS security prompt. See the <a href={release}>release notes</a> for first-launch steps and platform verification status.</p>
            </div>
          </div>
        </section>

        <section id="faq" className="section">
          <div className="wrap">
            <div className="section-heading">
              <p className="kicker">FAQ</p>
              <h2>Good to know.</h2>
            </div>
            <div className="questions">
              <details><summary>Which videos can I open?</summary><p>HeartReadr supports H.264 and HEVC (H.265) video in MP4 and MOV files.</p></details>
              <details><summary>Do my videos leave my computer?</summary><p>HeartReadr processes videos locally and leaves source files in place. Internet access is needed for the first OCR model download, or if the cached files are missing.</p></details>
              <details><summary>What if HeartReadr can’t read a number?</summary><p>It flags uncertain or missing readings and saves the source frame for review. You can confirm or correct a reading, or mark it unreadable. Unreadable values are blank in the CSV.</p></details>
              <details><summary>Can I stop a run and finish later?</summary><p>Choose <strong>Save and stop</strong> to write a checkpoint. Reopen the run from History and select the same source video to continue.</p></details>
            </div>
          </div>
        </section>
      </main>
      <footer className="site-footer"><div className="wrap"><Brand size={28} /><span>Desktop video OCR</span><a href="#top">Back to top ↑</a></div></footer>
    </>
  );
}
