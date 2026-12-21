import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Layout } from "./components/Layout";
import { ProfileProvider } from "./profile";
import { Home } from "./pages/Home";
import { About } from "./pages/About";
import { Art } from "./pages/Art";
import { Contact } from "./pages/Contact";
import { Login } from "./pages/Login";
import { NotFound } from "./pages/NotFound";
import { PostPage } from "./pages/PostPage";
import { Settings } from "./pages/Settings";
import { Splash } from "./pages/Splash";
import "./styles.css";

/** Forwards an old address, keeping what's after it (?view=feed and filters). */
function Moved({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ProfileProvider>
        <Routes>
          <Route index element={<Splash />} />
          <Route path="lamb" element={<Art />} />
          {/* Old addresses */}
          <Route path="art" element={<Moved to="/lamb" />} />
          <Route path="gallery" element={<Moved to="/echoof" />} />
          <Route element={<Layout />}>
            <Route path="echoof" element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="users/:handle" element={<Home />} />
            <Route path="posts/:id" element={<PostPage />} />
            <Route path="contact" element={<Contact />} />
            <Route path="login" element={<Login />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ProfileProvider>
    </BrowserRouter>
  </StrictMode>,
);
