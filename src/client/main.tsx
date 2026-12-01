import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { ProfileProvider } from "./profile";
import { Home } from "./pages/Home";
import { About } from "./pages/About";
import { Art } from "./pages/Art";
import { Contact } from "./pages/Contact";
import { Login } from "./pages/Login";
import { PostPage } from "./pages/PostPage";
import { Settings } from "./pages/Settings";
import { Splash } from "./pages/Splash";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ProfileProvider>
        <Routes>
          <Route index element={<Splash />} />
          <Route path="lamb" element={<Art />} />
          <Route path="art" element={<Navigate to="/lamb" replace />} /> {/* its old address */}
          <Route element={<Layout />}>
            <Route path="gallery" element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="users/:handle" element={<Home />} />
            <Route path="posts/:id" element={<PostPage />} />
            <Route path="contact" element={<Contact />} />
            <Route path="login" element={<Login />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </ProfileProvider>
    </BrowserRouter>
  </StrictMode>,
);
