// Commentaires d'une recette (voir netlify/functions/commentaires.mjs).
(() => {
  const bloc = document.querySelector("[data-commentaires]");
  if (!bloc) return;
  const recette = bloc.dataset.commentaires;
  const form = bloc.querySelector("form");
  const bouton = form.querySelector("button");
  const message = bloc.querySelector(".commentaires-message");

  // textContent partout : le texte des visiteurs n'est jamais lu comme du HTML.
  const el = (balise, classe, texte) => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    e.textContent = texte;
    return e;
  };

  function afficher(liste) {
    bloc.querySelector(".commentaires-nombre").textContent = liste.length ? `(${liste.length})` : "";
    bloc.querySelector(".commentaires-vide").hidden = liste.length > 0;
    bloc.querySelector(".commentaires-liste").replaceChildren(...liste.map(({ nom, texte, date }) => {
      const li = document.createElement("li");
      const tete = el("p", "commentaires-tete", "");
      const jour = el("time", "", new Date(date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
      jour.dateTime = date;
      tete.append(el("strong", "", nom), " · ", jour);
      li.append(tete, el("p", "commentaires-texte", texte));
      return li;
    }));
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    bouton.disabled = true;
    message.textContent = "Envoi…";
    try {
      const r = await fetch("/api/commentaires", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recette, ...Object.fromEntries(new FormData(form)) }),
      });
      const reponse = await r.json().catch(() => ({}));
      if (r.ok) form.reset();
      message.textContent = r.ok
        ? "Merci ! Votre commentaire apparaîtra ici après relecture."
        : reponse.erreur || "Le commentaire n'a pas pu être envoyé. Réessayez dans un instant.";
    } catch {
      message.textContent = "Le commentaire n'a pas pu être envoyé. Réessayez dans un instant.";
    }
    bouton.disabled = false;
  });

  fetch("/api/commentaires?recette=" + encodeURIComponent(recette))
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((liste) => { afficher(liste); bloc.hidden = false; })
    .catch(() => { /* service indisponible : le bloc reste caché */ });
})();
