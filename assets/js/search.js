// Recherche côté client : tous les mots saisis doivent être présents
// (titre, catégorie, tags, auteur, ingrédients), sans tenir compte des accents.
const normalize = (s) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe");

const form = document.querySelector(".search-form");
const input = form.elements.q;
const status = document.getElementById("search-status");
const items = [...document.querySelectorAll(".search-item")].map((el) => ({
  el,
  text: normalize(el.dataset.search),
}));

function update() {
  const words = normalize(input.value).split(/\s+/).filter(Boolean);
  let count = 0;
  for (const { el, text } of items) {
    const match = words.every((w) => text.includes(w));
    el.hidden = !match;
    if (match) count++;
  }
  status.textContent =
    count === 0
      ? "Aucune recette trouvée. Essayez un autre mot ou un ingrédient."
      : `${count} recette${count > 1 ? "s" : ""}`;
}

function save() {
  const q = input.value.trim();
  history.replaceState(null, "", q ? `?q=${encodeURIComponent(q)}` : location.pathname);
}

input.value = new URLSearchParams(location.search).get("q") || "";
input.addEventListener("input", update);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  update();
  save();
});
update();
