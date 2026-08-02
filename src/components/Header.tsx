import { A } from "@solidjs/router";
import logo from "~/DoomLogov2.png";
import { useTheme } from "~/lib/theme";
import "./Header.css";

const links = [
  { href: "/", label: "Home", end: true },
  { href: "/career", label: "Career" },
  { href: "/projects", label: "Projects" },
  { href: "/blog", label: "Blog" },
  { href: "/contact", label: "Contact" },
];

export default function Header() {
  const { theme, toggleTheme } = useTheme();

  return (
    <header class="site-header">
      <nav class="site-nav">
        <A href="/" class="site-logo" aria-label="Home" end>
          <img src={logo} alt="Logo" />
        </A>
        <div class="nav-actions">
          <ul class="nav-links">
            {links.map(link => (
              <li>
                <A href={link.href} end={link.end} activeClass="active">
                  {link.label}
                </A>
              </li>
            ))}
          </ul>
          <button
            type="button"
            class="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme() === "light" ? "Switch to dark mode" : "Switch to light mode"}
          >
            {theme() === "light" ? "Dark" : "Light"}
          </button>
        </div>
      </nav>
    </header>
  );
}
