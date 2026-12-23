// Notes en toques d'une recette (voir netlify/functions/notes.mjs).
(() => {
  const bloc = document.querySelector("[data-notes]");
  if (!bloc) return;
  const recette = bloc.dataset.notes;
  const choix = [...bloc.querySelectorAll("input")];
  const toques = bloc.querySelector(".notes-toques");
  const total = bloc.querySelector(".notes-total");
  const message = bloc.querySelector(".notes-message");
  const retirer = bloc.querySelector(".notes-retirer");
  const badge = document.querySelector("[data-note-badge]");
  const CLE = "tlc-note:" + recette;

  const lire = (cle) => { try { return localStorage.getItem(cle); } catch { return null; } };
  const ecrire = (cle, v) => { try { v === null ? localStorage.removeItem(cle) : localStorage.setItem(cle, v); } catch { /* navigation privée */ } };

  // Numéro au hasard gardé dans ce navigateur : il sert seulement à remplacer sa propre note.
  let visiteur = lire("tlc-visiteur");
  const monNumero = () => {
    if (!visiteur) { visiteur = crypto.randomUUID(); ecrire("tlc-visiteur", visiteur); }
    return visiteur;
  };

  const fr = (n) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });

  function afficherTotal({ nombre, moyenne }) {
    total.textContent = nombre
      ? `Note moyenne : ${fr(moyenne)} sur 5 (${nombre} avis)`
      : "Aucune note pour le moment : soyez la première personne à en donner une !";
    if (badge) {
      badge.hidden = !nombre;
      badge.querySelector("span").textContent = `${fr(moyenne)}/5 (${nombre} avis)`;
    }
    // Ajoute la moyenne à la fiche recette lue par Google.
    const fiche = document.querySelector('script[type="application/ld+json"]');
    if (!fiche) return;
    const donnees = JSON.parse(fiche.textContent);
    if (nombre) donnees.aggregateRating = { "@type": "AggregateRating", ratingValue: moyenne, ratingCount: nombre, bestRating: 5, worstRating: 1 };
    else delete donnees.aggregateRating;
    fiche.textContent = JSON.stringify(donnees);
  }

  function afficherChoix(note) {
    choix.forEach((c) => { c.checked = Number(c.value) === note; });
    toques.dataset.note = note;
    retirer.hidden = !note;
  }

  async function voter(note) {
    const avant = Number(lire(CLE)) || 0;
    afficherChoix(note);
    choix.forEach((c) => { c.disabled = true; });
    retirer.disabled = true;
    message.textContent = "Enregistrement…";
    try {
      const r = await fetch("/api/notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recette, visiteur: monNumero(), note }),
      });
      if (!r.ok) throw new Error(r.status);
      ecrire(CLE, note ? String(note) : null);
      ecrire("tlc-vote-le", String(Date.now()));
      afficherTotal(await r.json());
      message.textContent = note ? `Merci ! Votre note de ${note} sur 5 est bien enregistrée.` : "Votre note a été retirée.";
    } catch {
      afficherChoix(avant);
      message.textContent = "La note n'a pas pu être enregistrée. Réessayez dans un instant.";
    }
    choix.forEach((c) => { c.disabled = false; });
    retirer.disabled = false;
  }

  // Le vote part au clic, ou avec Entrée/Espace au clavier : les flèches ne font que choisir.
  let clavier = false;
  toques.addEventListener("keydown", (e) => {
    clavier = e.key.startsWith("Arrow");
    if ((e.key === "Enter" || e.key === " ") && e.target.checked) { e.preventDefault(); voter(Number(e.target.value)); }
  });
  toques.addEventListener("pointerdown", () => { clavier = false; });
  toques.addEventListener("change", (e) => {
    const note = Number(e.target.value);
    if (clavier) { toques.dataset.note = note; message.textContent = "Appuyez sur Entrée pour valider votre note."; }
    else voter(note);
  });
  bloc.querySelector("form").addEventListener("submit", (e) => e.preventDefault());
  retirer.addEventListener("click", () => voter(0));

  // Après un vote récent, on évite la copie gardée en cache pour voir sa note tout de suite.
  const vote = Number(lire("tlc-vote-le"));
  const frais = Date.now() - vote < 6 * 60 * 1000 ? "&frais=" + Date.now() : "";
  fetch("/api/notes?recette=" + encodeURIComponent(recette) + frais)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((t) => { afficherTotal(t); afficherChoix(Number(lire(CLE)) || 0); bloc.hidden = false; })
    .catch(() => { /* service indisponible : le bloc reste caché */ });
})();
