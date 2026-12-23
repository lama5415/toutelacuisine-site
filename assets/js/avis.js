// Avis d'une recette : note en toques et commentaires
// (voir netlify/functions/notes.mjs et commentaires.mjs).
(() => {
  const bloc = document.querySelector("[data-notes]");
  if (!bloc) return;
  const $ = (s) => bloc.querySelector(s);
  const recette = bloc.dataset.notes;
  const choix = [...bloc.querySelectorAll(".notes-toques input")];
  const toques = $(".notes-toques");
  const message = $(".notes-message");
  const retirer = $(".notes-retirer");
  const form = $(".avis-form");
  const tri = $(".avis-tete select");
  const badge = document.querySelector("[data-note-badge]");
  const CLE = "tlc-note:" + recette;

  const lire = (cle) => { try { return localStorage.getItem(cle); } catch { return null; } };
  const ecrire = (cle, v) => { try { v === null ? localStorage.removeItem(cle) : localStorage.setItem(cle, v); } catch { /* navigation privée */ } };
  const fr = (n) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  const envoyer = (adresse, corps) => fetch(adresse, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recette, ...corps }),
  });

  // Numéro au hasard gardé dans ce navigateur : il sert seulement à retrouver sa note et ses « Utile ».
  let visiteur = lire("tlc-visiteur");
  // crypto.randomUUID n'existe pas sur les navigateurs d'avant 2022.
  const hasard = () => crypto.randomUUID?.() ??
    [...crypto.getRandomValues(new Uint8Array(16))].map((o) => o.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  const monNumero = () => {
    if (!visiteur) { visiteur = hasard(); ecrire("tlc-visiteur", visiteur); }
    return visiteur;
  };

  // textContent partout : le texte des visiteurs n'est jamais lu comme du HTML.
  const el = (balise, classe, texte = "") => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    e.textContent = texte;
    return e;
  };

  function rangee(note) {
    const r = el("span", "toques");
    r.setAttribute("role", "img");
    r.setAttribute("aria-label", `${fr(note)} toques sur 5`);
    r.style.setProperty("--part", `${(note / 5) * 100}%`);
    for (const classe of ["", "toques-pleines"]) {
      const s = el("span", classe);
      for (let i = 0; i < 5; i++) s.append($("template[data-toque]").content.cloneNode(true));
      r.append(s);
    }
    return r;
  }

  /* ----- Notes ----- */

  function afficherTotal({ nombre, moyenne, repartition = [0, 0, 0, 0, 0] }) {
    $(".avis-moyenne").replaceChildren(rangee(moyenne), nombre ? `${fr(moyenne)} sur 5` : "Pas encore de note");
    $(".avis-nombre").textContent = nombre ? `${nombre} note${nombre > 1 ? "s" : ""}` : "Soyez la première personne à noter !";
    $(".avis-barres").replaceChildren(...[5, 4, 3, 2, 1].map((n) => {
      const part = nombre ? Math.round((repartition[n - 1] / nombre) * 100) : 0;
      const li = el("li");
      const barre = el("span", "avis-barre");
      const plein = el("i");
      plein.style.width = `${part}%`;
      barre.append(plein);
      li.append(el("span", "", `${n} toque${n > 1 ? "s" : ""}`), barre, el("span", "", `${part} %`));
      return li;
    }));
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
    form.hidden = !note; // comme la note, le commentaire vient après avoir choisi ses toques
  }

  async function voter(note) {
    const avant = Number(lire(CLE)) || 0;
    afficherChoix(note);
    choix.forEach((c) => { c.disabled = true; });
    retirer.disabled = true;
    message.textContent = "Enregistrement…";
    try {
      const r = await envoyer("/api/notes", { visiteur: monNumero(), note });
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
  // Recliquer sur sa note actuelle ne déclenche pas « change » : on la renvoie pour toujours répondre au clic.
  toques.addEventListener("click", (e) => {
    if (!clavier && e.target.value && e.target.value === lire(CLE) && e.target.value === toques.dataset.note) voter(Number(e.target.value));
  });
  $(".notes").addEventListener("submit", (e) => e.preventDefault());
  retirer.addEventListener("click", () => voter(0));

  /* ----- Commentaires ----- */

  let liste = [];

  function carte(avis) {
    const { id, nom, titre, note, texte, date } = avis;
    const li = el("li");
    const auteur = el("p", "avis-auteur");
    const rond = el("span", "avis-rond", [...nom][0].toUpperCase());
    rond.setAttribute("aria-hidden", "true");
    auteur.append(rond, el("strong", "", nom));
    li.append(auteur);
    const entete = el("p", "avis-titre");
    if (note) entete.append(rangee(note));
    if (titre) entete.append(el("span", "", titre));
    if (entete.children.length) li.append(entete);
    const jour = el("time", "", new Date(date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
    jour.dateTime = date;
    const ligne = el("p", "avis-date", "Avis laissé le ");
    ligne.append(jour);
    li.append(ligne, el("p", "avis-texte", texte));

    const compte = el("p", "avis-utile");
    const bouton = el("button", "", "Utile");
    bouton.type = "button";
    const CLE_UTILE = "tlc-utile:" + id;
    const maj = () => {
      compte.hidden = !avis.utile;
      compte.textContent = avis.utile > 1 ? `${avis.utile} personnes ont trouvé cela utile` : "Une personne a trouvé cela utile";
      bouton.setAttribute("aria-pressed", String(lire(CLE_UTILE) === "1"));
    };
    bouton.addEventListener("click", async () => {
      const utile = lire(CLE_UTILE) !== "1";
      bouton.disabled = true;
      try {
        const r = await envoyer("/api/commentaires?utile", { id, visiteur: monNumero(), utile });
        if (r.ok) {
          avis.utile = (await r.json()).utile;
          ecrire(CLE_UTILE, utile ? "1" : null);
          ecrire("tlc-vote-le", String(Date.now()));
        }
      } catch { /* pas de réseau : rien ne change */ }
      bouton.disabled = false;
      maj();
    });
    maj();
    li.append(compte, bouton);
    return li;
  }

  function afficherListe() {
    const triee = [...liste].sort((a, b) => (tri.value === "utile" && b.utile - a.utile) || b.date.localeCompare(a.date));
    $(".avis-compte").textContent = liste.length ? `(${liste.length})` : "";
    $(".avis-vide").hidden = liste.length > 0;
    tri.hidden = liste.length < 2;
    $(".avis-liste").replaceChildren(...triee.map(carte));
  }
  tri.addEventListener("change", afficherListe);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const bouton = form.querySelector("button");
    const retour = $(".avis-message");
    bouton.disabled = true;
    retour.textContent = "Envoi…";
    try {
      const r = await envoyer("/api/commentaires", { ...Object.fromEntries(new FormData(form)), note: Number(lire(CLE)) || Number(toques.dataset.note) });
      const reponse = await r.json().catch(() => ({}));
      if (r.ok) { form.reset(); form.hidden = true; }
      retour.textContent = r.ok
        ? "Merci ! Votre commentaire apparaîtra ici après relecture."
        : reponse.erreur || "Le commentaire n'a pas pu être envoyé. Réessayez dans un instant.";
    } catch {
      retour.textContent = "Le commentaire n'a pas pu être envoyé. Réessayez dans un instant.";
    }
    bouton.disabled = false;
  });

  /* ----- Chargement ----- */

  // Après un clic récent, on évite la copie gardée en cache pour voir son avis tout de suite.
  const frais = Date.now() - Number(lire("tlc-vote-le")) < 6 * 60 * 1000 ? "&frais=" + Date.now() : "";
  const charger = (adresse) => fetch(`${adresse}?recette=${encodeURIComponent(recette)}${frais}`)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

  Promise.all([charger("/api/notes"), charger("/api/commentaires").catch(() => [])])
    .then(([total, commentaires]) => {
      afficherTotal(total);
      const maNote = Number(lire(CLE)) || 0;
      afficherChoix(maNote);
      if (maNote) message.textContent = `Votre note : ${maNote} sur 5. Cliquez sur une autre toque pour la changer.`;
      liste = commentaires;
      afficherListe();
      bloc.hidden = false;
      if (location.hash === "#avis") bloc.scrollIntoView();
    })
    .catch(() => { /* service indisponible : le bloc reste caché */ });
})();
