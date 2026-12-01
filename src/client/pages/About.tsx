import { OwnerContent } from "../components/OwnerContent";
import { SocialLinks } from "../components/SocialLinks";
import { HomeLink } from "../components/Wordmark";

/** The about page: an image and some text. The owner edits both in place. */
export function About() {
  return (
    <>
      <div className="mb-8 flex justify-center">
        <HomeLink />
      </div>
      <OwnerContent page="about" title="About" empty="Nothing here yet." />
      <SocialLinks />
    </>
  );
}
