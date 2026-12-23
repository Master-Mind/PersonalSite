export interface SkillItem {
  name: string;
  /** Proficiency note pulled from "(Familiar)" etc. */
  level?: string;
}

export interface SkillGroup {
  name: string;
  items: SkillItem[];
}

export interface Entry {
  title: string;
  org?: string;
  /** Parenthetical after the org, e.g. "OOP C codebase". */
  note?: string;
  dates?: string;
  /** Plain lines under the entry heading ("Project Concept: ..."). */
  details: string[];
  bullets: string[];
}

export interface EntryGroup {
  name: string;
  entries: Entry[];
}

export interface Resume {
  headline: string[];
  skills: SkillGroup[];
  experience: EntryGroup[];
  education: Entry[];
}
