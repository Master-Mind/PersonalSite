// Hand-curated view of the resume for the /career page.
// Raw data comes from resume.generated.ts (rebuilt from resume/resume.docx);
// everything site-specific lives here so regenerating never clobbers it.
import { resume } from "./resume.generated";
import type { Entry, EntryGroup, SkillGroup } from "./types";

/** Short intro under the page title. Not in the resume, edit freely. */
export const intro =
  "Tools and infrastructure engineer with a background in game development. " +
  "I build and maintain the systems that keep studios shipping.";

export const headline: string[] = resume.headline;

/** Display names for skill groups. Unlisted groups get Title Cased. */
const skillGroupNames: Record<string, string> = {
  "PROGRAMING LANGUAGES": "Programming Languages",
};

/** Resume skill group names (as written in the docx) to leave off the site. */
const hiddenSkillGroups = new Set<string>([]);

/** Experience groups shown open; the rest are collapsed under "More". */
const primaryGroupNames = new Set(["Professional"]);

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s/])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase());

export const skills: SkillGroup[] = resume.skills
  .filter((g) => !hiddenSkillGroups.has(g.name))
  .map((g) => ({ ...g, name: skillGroupNames[g.name] ?? titleCase(g.name) }));

export const primaryExperience: Entry[] = resume.experience
  .filter((g) => primaryGroupNames.has(g.name))
  .flatMap((g) => g.entries);

export const otherExperience: EntryGroup[] = resume.experience.filter(
  (g) => !primaryGroupNames.has(g.name),
);

export const education: Entry[] = resume.education;
