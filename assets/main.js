// Inhoudsopgave: markeer de kop die nu in beeld is
const tocLinks = document.querySelectorAll(".toc a");

if (tocLinks.length && "IntersectionObserver" in window) {
  const linkById = new Map(
    [...tocLinks].map((link) => [decodeURIComponent(link.hash.slice(1)), link])
  );

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        tocLinks.forEach((link) => link.classList.remove("active"));
        linkById.get(entry.target.id)?.classList.add("active");
      });
    },
    // alleen het bovenste deel van het scherm telt als "actief"
    { rootMargin: "0px 0px -70% 0px" }
  );

  linkById.forEach((_, id) => {
    const heading = document.getElementById(id);
    if (heading) observer.observe(heading);
  });
}
