import { load } from "cheerio";
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import markdownIt from "markdown-it";
import markdownItAttrs from "markdown-it-attrs";

function slugify(text) {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default function (eleventyConfig) {
  eleventyConfig.addPlugin(syntaxHighlight);
  // fetched-checkouts staat in .gitignore (wordt bij elke build opgehaald),
  // maar Eleventy moet die pagina's wél bouwen
  eleventyConfig.setUseGitIgnore(false);
  eleventyConfig.addPassthroughCopy("./src/assets");
  eleventyConfig.addWatchTarget("./src/assets/");

  eleventyConfig.addTransform(
  "wrapContentAfterHeadings",
  (content, outputPath) => {
    if (outputPath && outputPath.endsWith(".html")) {
      const $ = load(content, { decodeEntities: false }); // behoud speciale tekens

      const main = $("main");
      if (main.length) {
        // Inhoudsopgave: elke heading krijgt een id en een link in <aside class="toc">
        const toc = $("aside.toc");
        if (toc.length) {
          const headings = main.find("h1, h2, h3, h4, h5, h6").toArray();
          const usedIds = new Set();
          const list = toc.find("ol");

          headings.forEach((el) => {
            const heading = $(el);
            const text = heading.text().trim();
            let id = heading.attr("id") || slugify(text) || "section";
            const base = id;
            for (let i = 2; usedIds.has(id); i++) id = `${base}-${i}`;
            usedIds.add(id);
            heading.attr("id", id);

            const level = Number(el.tagName.slice(1));
            const link = $("<a></a>").attr("href", `#${id}`).text(text);
            list.append($(`<li class="toc-h${level}"></li>`).append(link));
          });

          if (headings.length === 0) toc.remove();

          // Lege <title> vullen met de eerste h1
          const title = $("title");
          if (!title.text().trim() && headings.length) {
            title.text($(headings[0]).text().trim());
          }
        }

        // Escaping van code blocks binnen <main>
        main.find("pre > code").each((_, el) => {
          const code = $(el).html();
          $(el).text(code); // veilig tonen
        });

        // Alleen de inhoud van main vervangen
        $("main").html(main.html());
      }

      return $.root().html(); // of content met aangepaste main
    }

    return content;
  }
);

  // Alle wiki-pagina's (zie src/check-outs/fetch-checkouts.js) ingedeeld per categorie.
  // Gebruik: collections.wiki.blogs, collections.wiki.sprints, ...
  eleventyConfig.addCollection("wiki", (collectionApi) => {
    const byOrder = (a, b) =>
      a.data.wiki.sortKey - b.data.wiki.sortKey ||
      a.data.wiki.title.localeCompare(b.data.wiki.title, "nl", { numeric: true });

    const pages = collectionApi.getFilteredByTag("wiki");
    const inCategory = (category) =>
      pages.filter((page) => page.data.wiki.category === category).sort(byOrder);

    const sprintNumbers = [
      ...new Set(inCategory("sprints").map((page) => page.data.wiki.sprint)),
    ].sort((a, b) => b - a); // nieuwste sprint eerst

    const sprints = sprintNumbers.map((number) => {
      const sprintPages = inCategory("sprints").filter(
        (page) => page.data.wiki.sprint === number
      );
      let checkouts = sprintPages.filter((page) => page.data.wiki.kind === "checkout");
      let extra = sprintPages.filter((page) => page.data.wiki.kind !== "checkout");

      // Sprint zonder genummerde check-outs (bv. sprint 19): toon de losse pagina's
      // als genummerde tegels. Een "Overzicht check-outs" (sortKey 0) blijft een link.
      if (checkouts.length === 0) {
        checkouts = extra.filter((page) => page.data.wiki.sortKey !== 0);
        extra = extra.filter((page) => page.data.wiki.sortKey === 0);
      }

      return {
        number,
        name: sprintPages.find((page) => page.data.wiki.sprintName)?.data.wiki.sprintName,
        checkouts,
        extra,
      };
    });

    return {
      blogs: inCategory("blogs"),
      sprints,
      svelte: inCategory("svelte"),
      spiekbrieven: inCategory("spiekbrieven"),
      events: inCategory("events"),
      notities: inCategory("notities"),
    };
  });

  return {
    dir: {
      input: "src",
      output: "public",
    },
    pathPrefix: "/i-love-web/",
  };
}
