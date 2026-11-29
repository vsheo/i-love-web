// Haalt ALLE pagina's uit de GitHub wiki op, deelt ze in en schrijft ze
// met frontmatter naar src/check-outs/fetched-checkouts/.
//
// Een GitHub wiki is zelf een git repo, dus we clonen die in een tijdelijke
// map. Zo komen nieuwe wiki-pagina's er automatisch bij.
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";

const WIKI_REPO = "https://github.com/vsheo/i-love-web.wiki.git";
const WIKI_URL = "https://github.com/vsheo/i-love-web/wiki/";
const PATH_PREFIX = "/i-love-web/";

// Wiki-pagina's die we niet als losse pagina willen
const SKIP = new Set(["Home", "_Sidebar", "_Footer"]);

// Pagina's die geen blog zijn maar naslag/notities.
// Alles wat niet in een andere categorie valt wordt een blog.
const NOTITIES = new Set(["jsdoc", "RAPPE-audit-‐-template"]);

const outputDir = path.join(process.cwd(), "src", "check-outs", "fetched-checkouts");

// ---------------------------------------------------------------- helpers
const normalize = (name) => name.replace(/[‐‑–—]/g, "-");

const slugify = (name) =>
  normalize(name)
    .replace(/&/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

// "break-the-web-opdracht" -> "Break the web opdracht"
const humanize = (text) => {
  const t = normalize(text).replace(/[-:]+/g, " ").replace(/\s+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

// Eerste "# kop" uit de markdown (niet uit codeblokken), zonder link-syntax
const firstHeading = (content) => {
  const match = content.replace(/```[\s\S]*?```/g, "").match(/^#\s+(.+)$/m);
  if (!match) return null;
  const title = match[1].replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
  return title.charAt(0).toUpperCase() + title.slice(1);
};

// "10-9-24" -> { text, key } waarbij key sorteerbaar is (20240910)
const parseDate = (text) => {
  const match = text.match(/^(\d{1,2})-(\d{1,2})-(\d{1,4})/);
  if (!match) return null;
  const [, d, m, y] = match;
  // "24" -> 2024, typfout "4" -> 2024
  const year = y.length === 4 ? +y : y.length === 1 ? 2020 + +y : 2000 + +y;
  return { text: `${+d}-${+m}-${y}`, key: year * 10000 + +m * 100 + +d };
};

// Lege placeholder-pagina's (alleen een link naar de inhoudsopgave) overslaan
const isPlaceholder = (content) =>
  content.replace(/\[[^\]]*\]\([^)]*\)/g, "").trim() === "";

// Object.groupBy bestaat pas vanaf Node 21, de GitHub Action draait op Node 20
const groupBy = (list, fn) =>
  list.reduce((acc, item) => {
    (acc[fn(item)] ??= []).push(item);
    return acc;
  }, {});

// ---------------------------------------------------------------- indeling
function classify(name, content) {
  const n = normalize(name);

  if (NOTITIES.has(name)) {
    return { category: "notities", title: firstHeading(content) || humanize(n) };
  }

  const spiek = n.match(/^Spiekbrief-semester-(\d+)-(midterm|endterm)(?:-v(\d+))?/i);
  if (spiek) {
    const [, sem, term, version] = spiek;
    return {
      category: "spiekbrieven",
      title: `Semester ${sem} · ${term}${version ? ` (v${version})` : ""}`,
      sortKey: +sem * 100 + (term.toLowerCase() === "midterm" ? 0 : 50) + +(version || 0),
    };
  }

  const event = n.match(/^performance-now.*dag-(\d+)/i);
  if (event) {
    return { category: "events", title: `performance.now() · dag ${event[1]}`, sortKey: +event[1] };
  }

  const sprintMatch = n.match(/sprint-?(\d+)/i);
  if (sprintMatch) return classifySprint(n, +sprintMatch[1], content);

  // Svelte tutorial-notities (de remote functions pagina is een blog)
  if (/svelte/i.test(n) && !/remote-functions/i.test(n)) {
    const isIndex = /^Basic-svelte$/i.test(n);
    return {
      category: "svelte",
      title: isIndex ? "Overzicht basic svelte" : humanize(n.replace(/^Basic-/i, "")),
      sortKey: isIndex ? 0 : 1,
    };
  }

  return { category: "blogs", title: firstHeading(content) || humanize(n) };
}

function classifySprint(n, sprint, content) {
  // Alles na "sprint-12" / "sprint-12:" / "sprint-12 -"
  const rest = n.replace(/^.*?sprint-?\d+/i, "").replace(/^[-:\s]+/, "");
  const base = { category: "sprints", sprint };

  if (/^checkouts$/i.test(rest)) {
    return { ...base, kind: "extra", title: "Overzicht check-outs", sortKey: 0 };
  }

  // "checkout-3" of "ch12-13-05"
  const numbered = rest.match(/^(?:checkout-|ch)(\d+)(?:-+(.+))?$/i);
  if (numbered) {
    return { ...base, kind: "checkout", number: +numbered[1], dateText: numbered[2] || null };
  }

  // "10-9-24", "14-9-24-en-15-9-24" of "14-2-25-&-we-love-web"
  const dated = rest.match(/^(\d+-\d+-\d+)(?:-en-(\d+-\d+-\d+))?/);
  if (dated) {
    const extraText = rest.slice(dated[0].length).replace(/^[-&\s]+/, "");
    return {
      ...base,
      kind: "checkout",
      dateText: dated[2] ? `${dated[1]} en ${dated[2]}` : dated[1],
      extraText: extraText ? humanize(extraText.replace(/we-love-web/i, "We Love Web")) : null,
      dateKey: parseDate(dated[1]).key,
    };
  }

  if (/we-love-web/i.test(n)) {
    const who = rest
      .replace(/we-love-web/i, "")
      .replace(/^[-:&\s]+|[-:&\s]+$/g, "")
      .replace(/^met-/i, "");
    return {
      ...base,
      kind: "extra",
      title: `We Love Web${who ? ` · ${humanize(who)}` : ""}`,
      sortKey: 1,
    };
  }

  if (/^CS-/i.test(rest)) {
    return { ...base, kind: "extra", title: `Cyber security · ${humanize(rest.slice(3))}`, sortKey: 2 };
  }

  return { ...base, kind: "extra", title: humanize(rest), sortKey: 3 };
}

// ---------------------------------------------------------------- main
function cloneWiki() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ilw-wiki-"));
  execFileSync("git", ["clone", "--quiet", "--depth", "1", WIKI_REPO, dir], { stdio: "inherit" });
  return dir;
}

function main() {
  const wikiDir = cloneWiki();
  const files = fs
    .readdirSync(wikiDir)
    .filter((f) => /\.(md|asciidoc)$/i.test(f))
    .sort((a, b) => a.localeCompare(b, "nl", { numeric: true }));

  const pages = [];
  const skipped = [];
  const usedSlugs = new Set();

  for (const file of files) {
    const name = file.replace(/\.(md|asciidoc)$/i, "");
    const content = fs.readFileSync(path.join(wikiDir, file), "utf-8");
    if (SKIP.has(name) || isPlaceholder(content)) {
      skipped.push(name);
      continue;
    }

    let slug = slugify(name);
    while (usedSlugs.has(slug)) slug += "-2";
    usedSlugs.add(slug);

    pages.push({ name, slug, content, ...classify(name, content) });
  }

  // Sprint-namen ("Sprint 1: Your Tribe") uit de inhoud halen
  const sprintNames = {};
  for (const page of pages.filter((p) => p.category === "sprints")) {
    const match = page.content.match(new RegExp(`Sprint\\s+${page.sprint}:\\s*([^<\\n]+)`, "i"));
    if (match && !sprintNames[page.sprint]) sprintNames[page.sprint] = match[1].trim();
  }

  // Check-outs per sprint sorteren en nummeren
  const bySprint = groupBy(
    pages.filter((p) => p.kind === "checkout"),
    (p) => p.sprint
  );
  for (const [sprint, checkouts] of Object.entries(bySprint)) {
    checkouts.sort((a, b) => (a.number ?? a.dateKey) - (b.number ?? b.dateKey));
    checkouts.forEach((page, i) => {
      page.number ??= i + 1;
      page.sortKey = page.number;
      const details = [page.dateText, page.extraText].filter(Boolean).join(" · ");
      page.title = `Check-out ${page.number}${details ? ` · ${details}` : ""}`;
      page.label = String(page.number);
      page.sprintName = sprintNames[sprint];
    });
  }
  for (const page of pages) {
    if (page.category === "sprints") page.sprintName ??= sprintNames[page.sprint];
  }

  // Links naar andere wiki-pagina's omzetten naar links op de site
  const slugByName = new Map(pages.map((p) => [p.name, p.slug]));
  const rewriteLinks = (content) =>
    content.replace(
      new RegExp(`${WIKI_URL.replace(/[.]/g, "\\.")}([^)\\s"'#]+)(#[^)\\s"']*)?`, "g"),
      (url, target, hash = "") => {
        let decoded = target;
        try {
          decoded = decodeURIComponent(target);
        } catch {}
        const slug = slugByName.get(decoded);
        return slug ? `${PATH_PREFIX}${slug}/${hash}` : url;
      }
    );

  // Oude bestanden weghalen zodat hernoemde/verwijderde wiki-pagina's verdwijnen
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  for (const page of pages) {
    const pageTitle =
      page.category === "sprints" ? `Sprint ${page.sprint} · ${page.title}` : page.title;

    const wiki = {
      category: page.category,
      title: page.title,
      sortKey: page.sortKey ?? 0,
      source: `${WIKI_URL}${encodeURIComponent(page.name)}`,
    };
    if (page.category === "sprints") {
      Object.assign(wiki, { sprint: page.sprint, kind: page.kind });
      if (page.label) wiki.label = page.label;
      if (page.sprintName) wiki.sprintName = page.sprintName;
    }

    const tags = ["wiki", page.category];
    if (page.category === "sprints") tags.push(`sprint ${page.sprint}`);

    // JSON is geldige YAML, zo hoeven we niets te escapen.
    // templateEngineOverride: md -> sommige pagina's bevatten {{ }} / {% %} (Svelte, Liquid)
    const frontMatter = [
      "---",
      `title: ${JSON.stringify(pageTitle)}`,
      "layout: base.njk",
      "templateEngineOverride: md",
      `tags: ${JSON.stringify(tags)}`,
      `wiki: ${JSON.stringify(wiki)}`,
      "---",
      "",
    ].join("\n");

    fs.writeFileSync(
      path.join(outputDir, `${page.slug}.md`),
      frontMatter + rewriteLinks(page.content),
      "utf-8"
    );
  }

  fs.rmSync(wikiDir, { recursive: true, force: true });

  const counts = Object.entries(groupBy(pages, (p) => p.category))
    .map(([category, list]) => `${category}: ${list.length}`)
    .join(", ");
  console.log(`Saved ${pages.length} wiki pages (${counts})`);
  if (skipped.length) console.log(`Skipped ${skipped.length}: ${skipped.join(", ")}`);
}

main();
