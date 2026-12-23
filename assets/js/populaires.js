// Accueil : place les recettes les mieux notées en tête de « Nos recettes populaires ».
// Tant qu'il n'y a pas assez de notes, les recettes choisies par défaut complètent.
(async () => {
  const grille = document.querySelector("[data-populaires]");
  if (!grille) return;
  const toque = document.querySelector("template[data-toque]");
  try {
    // Après un vote récent (voir notes.js), on évite la copie gardée en cache.
    let vote = 0;
    try { vote = Number(localStorage.getItem("tlc-vote-le")); } catch { /* navigation privée */ }
    const frais = Date.now() - vote < 6 * 60 * 1000 ? "&frais=" + Date.now() : "";
    const r = await fetch("/api/notes?classement" + frais);
    if (!r.ok) return;
    const classement = await r.json();
    if (!classement.length) return;

    const defaut = [...grille.children];
    const chemin = (carte) => new URL(carte.querySelector("a").href).pathname;
    const presentes = new Map(defaut.map((c) => [chemin(c), c]));
    // Les autres cartes ne sont téléchargées que si une recette notée n'est pas déjà affichée.
    const manque = classement.slice(0, defaut.length).some((n) => !presentes.has(n.recette));
    const cartes = manque ? await (await fetch(grille.dataset.populaires)).json() : {};

    const creer = (html) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };
    const notees = [];
    for (const { recette, nombre, moyenne } of classement) {
      if (notees.length === defaut.length) break;
      const carte = presentes.get(recette) ?? (cartes[recette] && creer(cartes[recette]));
      if (!carte) continue; // recette supprimée du site depuis
      const note = toque.content.firstElementChild.cloneNode(true);
      note.append(`${moyenne.toLocaleString("fr-FR")}/5 (${nombre} avis)`);
      carte.querySelector(".card-meta").prepend(note);
      notees.push(carte);
    }
    const suite = defaut.filter((c) => !notees.includes(c));
    grille.replaceChildren(...[...notees, ...suite].slice(0, defaut.length));
  } catch { /* service indisponible : on garde le choix par défaut */ }
})();
