import { MetaProvider, Title } from "@solidjs/meta";
import { Router } from "@solidjs/router";
import { FileRoutes } from "@solidjs/start/router";
import { Suspense } from "solid-js";
import Header from "~/components/Header";
import Footer from "~/components/Footer";
import { ThemeProvider } from "~/lib/theme";
import "./app.css";

export default function App() {
  return (
    <Router
      root={props => (
        <ThemeProvider>
          <MetaProvider>
            <Title>Philip Hollingsworth</Title>
            <div class="app-shell">
              <Header />
              <main class="site-main">
                <Suspense>{props.children}</Suspense>
              </main>
              <Footer />
            </div>
          </MetaProvider>
        </ThemeProvider>
      )}
    >
      <FileRoutes />
    </Router>
  );
}
