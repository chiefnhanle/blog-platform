import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { ProfileProvider } from "./profile";
import { Home } from "./pages/Home";
import { Art } from "./pages/Art";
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
          <Route path="art" element={<Art />} />
          <Route element={<Layout />}>
            <Route path="gallery" element={<Home />} />
            <Route path="users/:handle" element={<Home />} />
            <Route path="posts/:id" element={<PostPage />} />
            <Route path="login" element={<Login />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </ProfileProvider>
    </BrowserRouter>
  </StrictMode>,
);
