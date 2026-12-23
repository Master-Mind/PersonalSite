// Turns resume/resume.docx into src/data/resume.generated.ts.
// Runs from the Vite plugin (dev + build) or directly: `npm run resume`.
// Relies on the Word paragraph styles used in the resume:
//   Heading4 (before skills)  -> headline
//   "SKILLS"                  -> start of skills section
//   Heading6 (in skills)      -> skill item, anything else -> skill group
//   Heading1 "EXPERIENCE"     -> start of experience section
//   Heading1 "EDUCATION"      -> start of education section (any non-bullet line = entry)
//   Heading3 / NormalWeb      -> experience group (Professional, Student Projects, ...)
//   Heading2                  -> entry "Title, Org, Dates"
//   Normal                    -> entry detail line (or entry heading if group has none yet)
//   Heading5 / ListParagraph  -> bullet
// Contact lines (email, phone, ...) are dropped on purpose.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_DOCX = resolve(root, "resume/resume.docx");
export const DEFAULT_OUT = resolve(root, "src/data/resume.generated.ts");

const LEVELS = ["Familiar", "Proficient", "Extensively Proficient"];

/** Minimal zip reader: returns the named entry as a UTF-8 string. */
function readZipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip central directory");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const skip = nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      if (method === 0) return data.toString("utf8");
      if (method === 8) return inflateRawSync(data).toString("utf8");
      throw new Error(`unsupported zip compression method ${method}`);
    }
    p += 46 + skip;
  }
  throw new Error(`${wanted} not found in docx`);
}

const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === "#") return String.fromCodePoint(parseInt(e.slice(e[1] === "x" ? 2 : 1), e[1] === "x" ? 16 : 10));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e.toLowerCase()];
  });

const clean = (s) => s.replace(/\s+/g, " ").replace(/\s*\/\s*/g, "/").trim();

/** Yields { style, numbered, text } for every non-empty paragraph. */
function* paragraphs(xml) {
  const open = /<w:p(?=[\s>/])([^>]*)>/g;
  let m;
  while ((m = open.exec(xml))) {
    if (m[1].endsWith("/")) continue;
    const end = xml.indexOf("</w:p>", open.lastIndex);
    const body = xml.slice(open.lastIndex, end);
    open.lastIndex = end;
    let text = "";
    for (const t of body.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>/g)) {
      text += t[1] !== undefined ? decode(t[1]) : " ";
    }
    text = text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    yield {
      style: body.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? "Normal",
      numbered: body.includes("<w:numPr>"),
      text,
    };
  }
}

function parseSkill(text) {
  const m = text.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (m && LEVELS.includes(m[2].trim())) return { name: clean(m[1]), level: m[2].trim() };
  return { name: clean(text) };
}

/** "Title, Org (note), Dates" -> parts. Splits on first and last comma. */
function parseEntryLine(text) {
  const parts = text.split(",").map((s) => s.trim());
  const entry = { title: clean(parts[0]) };
  if (parts.length >= 3) {
    const org = parts.slice(1, -1).join(", ");
    const m = org.match(/^(.*?)\s*\(([^)]+)\)$/);
    entry.org = clean(m ? m[1] : org);
    if (m) entry.note = m[2].trim();
  }
  if (parts.length >= 2) entry.dates = parts.at(-1).replace(/\s*-\s*/g, " – ");
  return { ...entry, details: [], bullets: [] };
}

export function parseResume(docxBuffer) {
  const xml = readZipEntry(docxBuffer, "word/document.xml");
  const resume = { headline: [], skills: [], experience: [], education: [] };
  let section = "preamble";
  let group = null;
  let entry = null;

  for (const { style, numbered, text } of paragraphs(xml)) {
    if (/^skills$/i.test(text)) { section = "skills"; continue; }
    if (style === "Heading1") {
      entry = null;
      if (/experience/i.test(text)) { section = "experience"; group = null; }
      else if (/education/i.test(text)) { section = "education"; group = { name: "Education", entries: resume.education }; }
      else throw new Error(`unknown top-level section "${text}" – teach scripts/resume-to-data.mjs about it`);
      continue;
    }

    if (section === "preamble") {
      if (style === "Heading4") resume.headline.push(clean(text));
      continue; // contact lines are deliberately ignored
    }

    if (section === "skills") {
      if (style === "Heading6") {
        if (!group) throw new Error(`skill "${text}" has no group`);
        const last = group.items.at(-1);
        const lone = text.match(/^\(([^)]+)\)$/);
        if (lone && last) last.level = lone[1].trim(); // "(Extensively Proficient)" on its own line
        else group.items.push(parseSkill(text));
      } else {
        group = { name: clean(text), items: [] };
        resume.skills.push(group);
      }
      continue;
    }

    const isBullet = numbered || style === "Heading5" || style === "ListParagraph";

    if (section === "education") {
      if (!isBullet) { entry = parseEntryLine(text); resume.education.push(entry); }
      else if (!entry) throw new Error(`education bullet "${text}" has no entry`);
      else entry.bullets.push(text);
      continue;
    }

    // experience
    if (style === "Heading3" || style === "Heading4" || style === "NormalWeb") {
      group = { name: clean(text), entries: [] };
      resume.experience.push(group);
      entry = null;
    } else if (!group) {
      throw new Error(`"${text}" appears before any experience group`);
    } else if (style === "Heading2" || (!entry && !numbered)) {
      entry = parseEntryLine(text);
      group.entries.push(entry);
    } else if (!entry) {
      throw new Error(`"${text}" appears before any entry in "${group.name}"`);
    } else if (isBullet) {
      entry.bullets.push(text);
    } else {
      entry.details.push(text);
    }
  }

  resume.skills = resume.skills.filter((g) => g.items.length);
  const entries = resume.experience.reduce((n, g) => n + g.entries.length, 0);
  if (!resume.skills.length || !entries) {
    throw new Error(
      `resume parse looks wrong (${resume.skills.length} skill groups, ${entries} entries) – did the docx structure change?`,
    );
  }
  return resume;
}

/** Regenerates the data file. Returns true if it changed. */
export function generateResumeData({ docx = DEFAULT_DOCX, out = DEFAULT_OUT, log = console } = {}) {
  if (!existsSync(docx)) {
    if (!existsSync(out)) throw new Error(`[resume] ${docx} missing and no ${out} to fall back on`);
    log.warn(`[resume] ${docx} not found, keeping existing generated data`);
    return false;
  }
  const resume = parseResume(readFileSync(docx));
  const content =
    `// AUTO-GENERATED from resume/resume.docx by scripts/resume-to-data.mjs. Do not edit.\n` +
    `// Curate what the site shows in src/data/career.ts instead.\n` +
    `import type { Resume } from "./types";\n\n` +
    `export const resume: Resume = ${JSON.stringify(resume, null, 2)};\n`;
  if (existsSync(out) && readFileSync(out, "utf8") === content) return false;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, content);
  log.info(`[resume] wrote ${out}`);
  return true;
}

/** Vite plugin: regenerate on dev/build start and when the docx changes in dev. */
export function resumeData(options = {}) {
  const docx = options.docx ?? DEFAULT_DOCX;
  return {
    name: "resume-data",
    buildStart() {
      generateResumeData({ ...options, docx });
    },
    configureServer(server) {
      server.watcher.add(docx);
      server.watcher.on("change", (file) => {
        if (resolve(file) !== docx) return;
        try {
          generateResumeData({ ...options, docx });
        } catch (err) {
          server.config.logger.error(String(err));
        }
      });
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateResumeData({ docx: process.argv[2] ? resolve(process.argv[2]) : DEFAULT_DOCX });
}
