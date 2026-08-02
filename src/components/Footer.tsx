import "./Footer.css";

export default function Footer() {
  return (
    <footer class="site-footer">
      <div class="footer-inner">
        <p class="footer-copy">© {new Date().getFullYear()} Philip Hollingsworth</p>
        <ul class="footer-links">
          <li>
            <a href="https://github.com/Master-Mind" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </li>
          <li>
            <a href="https://codeberg.org/Master-Mind" target="_blank" rel="noreferrer">
              Codeberg
            </a>
          </li>
          <li>
            <a href="https://www.linkedin.com/in/hollingsworthphilip/" target="_blank" rel="noreferrer">
              LinkedIn
            </a>
          </li>
          <li>
            <a href="/contact">Contact</a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
