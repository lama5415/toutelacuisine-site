// Relecture des recettes proposées et des commentaires
// (voir netlify/functions/recettes.mjs et commentaires.mjs).
import { getToken, login, clearToken } from "/app/auth.js";
import { CATEGORIES, publishRecipe } from "/app/github.js";
import { compressImage } from "/app/images.js";

const $ = (s) => document.querySelector(s);
const API = "/api/commentaires?moderation";
const API_RECETTES = "/api/recettes?moderation";
const entetes = () => ({ Authorization: `Bearer ${getToken()}`, "content-type": "application/json" });

const el = (balise, classe, texte = "") => {
  const e = document.createElement(balise);
  e.className = classe;
  e.textContent = texte;
  return e;
};

function connexion(message = "") {
  $("#page").hidden = true;
  $("#login-screen").hidden = false;
  $("#login-error").textContent = message;
  $("#login-error").hidden = !message;
}

async function agir(action, cle) {
  $("#etat").textContent = "Enregistrement…";
  const r = await fetch(API, { method: "POST", headers: entetes(), body: JSON.stringify({ action, cle }) }).catch(() => null);
  await charger();
  $("#etat").textContent = !r?.ok ? "L'action n'a pas abouti. Réessayez."
    : action === "publier" ? "Commentaire publié. Il apparaîtra sur la recette d'ici une minute." : "Commentaire supprimé.";
}

function carte({ cle, nom, titre, note, texte, date }, enAttente) {
  const chemin = `/${cle.split("|")[1]}/`;
  const c = el("article", "com");
  const tete = el("p", "com-tete");
  const lien = el("a", "", chemin.split("/").at(-2).replaceAll("-", " "));
  lien.href = chemin;
  tete.append(el("strong", "", nom), ` · ${new Date(date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })} · `, lien);
  const actions = el("div", "com-actions");
  if (enAttente) {
    const oui = el("button", "btn btn-primary", "Publier");
    oui.onclick = () => agir("publier", cle);
    actions.append(oui);
  }
  const non = el("button", "btn btn-ghost", "Supprimer");
  non.onclick = () => { if (confirm(`Supprimer définitivement le commentaire de ${nom} ?`)) agir("supprimer", cle); };
  actions.append(non);
  c.append(tete);
  if (note) c.append(el("p", "com-note", `${note}/5 toques`));
  if (titre) c.append(el("p", "com-titre", titre));
  c.append(el("p", "com-texte", texte), actions);
  return c;
}

/* ----- Recettes proposées ----- */

// « 45 minutes », « 2 heures » ou « 1 h 15 » : formats compris par layouts/partials/seo/duration.html.
const minutes = (n) => {
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h && m) return `${h} h ${String(m).padStart(2, "0")}`;
  return h ? `${h} heure${h > 1 ? "s" : ""}` : m ? `${m} minute${m > 1 ? "s" : ""}` : "";
};

const retirerRecette = (id) =>
  fetch(API_RECETTES, { method: "POST", headers: entetes(), body: JSON.stringify({ action: "retirer", id }) }).then((r) => r.ok, () => false);

async function lirePhoto(id) {
  const r = await fetch(`${API_RECETTES}&photo=${id}`, { headers: entetes() });
  if (!r.ok) throw new Error("la photo n'a pas pu être chargée");
  return r.blob();
}

function carteRecette(r) {
  const c = el("article", "com");
  c.append(el("p", "com-tete", `${r.nom} · ${new Date(r.date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })}`), el("p", "com-titre", r.titre));
  c.append(el("p", "", `${CATEGORIES[r.categorie]} · ${r.difficulte} · budget : ${r.budget.toLowerCase()} · ${r.personnes} personne${r.personnes > 1 ? "s" : ""} · préparation ${minutes(r.preparation)}${r.cuisson ? ` · cuisson ${minutes(r.cuisson)}` : ""}`));
  if (r.photo) {
    const img = el("img", "");
    img.alt = `Photo de ${r.nom}`;
    lirePhoto(r.id).then((b) => { img.src = URL.createObjectURL(b); }, () => { img.replaceWith(el("p", "vide", "La photo n'a pas pu être chargée.")); });
    c.append(img);
  }
  const liste = (balise, titre, lignes) => {
    const l = el(balise, "");
    l.append(...lignes.map((x) => el("li", "", x)));
    c.append(el("h3", "", titre), l);
  };
  liste("ul", "Ingrédients", r.ingredients);
  liste("ol", "Préparation", r.etapes);
  if (r.astuce) liste("ul", "Astuce", [r.astuce]);

  const actions = el("div", "com-actions");
  const oui = el("button", "btn btn-primary", "Publier");
  const non = el("button", "btn btn-ghost", "Supprimer");
  const etat = $("#etat");
  const suivi = el("p", "vide");
  suivi.setAttribute("role", "status");
  oui.onclick = async () => {
    oui.disabled = non.disabled = true;
    try {
      const { url } = await publishRecipe({
        title: r.titre, category: r.categorie, difficulty: r.difficulte, cost: r.budget, tags: [], author: r.nom,
        prep_time: minutes(r.preparation), cook_time: minutes(r.cuisson), serves: `${r.personnes} personne${r.personnes > 1 ? "s" : ""}`,
        ingredients: r.ingredients, steps: r.etapes.map((text) => ({ text, photos: [] })), tips: r.astuce ? [r.astuce] : [],
        // Refaite ici : ce qui part sur le site est toujours un JPEG propre, sans données cachées (lieu, appareil).
        mainPhoto: r.photo ? await compressImage(await lirePhoto(r.id)) : null, wine_pairing: "", draft: false,
      }, (message) => { suivi.textContent = message; });
      const retiree = await retirerRecette(r.id);
      const lien = el("a", "", "la voir");
      lien.href = url;
      if (retiree) await charger();
      else suivi.textContent = "Recette publiée, mais restée dans la liste : supprimez-la d'ici, sans la publier à nouveau.";
      etat.replaceChildren(`« ${r.titre} » est publiée. Elle sera en ligne d'ici 2 minutes : `, lien, ".");
      etat.scrollIntoView({ block: "center" });
      non.disabled = false;
    } catch (e) {
      suivi.textContent = `La recette n'a pas pu être publiée (${e.message}). Elle reste en attente : réessayez.`;
      oui.disabled = non.disabled = false;
    }
  };
  non.onclick = async () => {
    if (!confirm(`Supprimer définitivement la recette « ${r.titre} » de ${r.nom} ?`)) return;
    const ok = await retirerRecette(r.id);
    await charger();
    etat.textContent = ok ? "Recette supprimée." : "L'action n'a pas abouti. Réessayez.";
  };
  actions.append(oui, non);
  c.append(actions, suivi);
  return c;
}

/* ----- Chargement ----- */

const nomDuCompte = () => fetch("https://api.github.com/user", { headers: { Authorization: `Bearer ${getToken()}` } })
  .then((r) => r.json()).then((u) => (u.login ? `« ${u.login} »` : ""), () => "");

async function charger() {
  const [r, p] = await Promise.all([API, API_RECETTES].map((a) => fetch(a, { headers: entetes() }).catch(() => null)));
  if (!r?.ok || !p?.ok) {
    const echec = r?.ok ? p : r;
    const { code } = await echec?.json().catch(() => ({})) ?? {};
    if (code === "connexion" || code === "droits") {
      const compte = code === "droits" ? await nomDuCompte() : "";
      clearToken();
      return connexion(code === "droits"
        ? `Vous êtes connecté à GitHub avec le compte ${compte || "d'une autre personne"}, qui n'a pas le droit de modifier le site. Déconnectez-vous de github.com, puis reconnectez-vous avec le bon compte.`
        : "La connexion a expiré, ou GitHub l'a refusée. Reconnectez-vous.");
    }
    return connexion(`La connexion à GitHub a réussi, mais la liste n'a pas pu être chargée (${code ?? echec?.status ?? "pas de réseau"}). Rechargez la page dans un instant.`);
  }
  $("#login-screen").hidden = true;
  $("#page").hidden = false;
  const { attente: recettes } = await p.json();
  $("#nb-recettes").textContent = recettes.length ? `(${recettes.length})` : "";
  $("#recettes").replaceChildren(...(recettes.length ? recettes.map(carteRecette) : [el("p", "vide", "Aucune recette à valider pour le moment.")]));
  const { attente, publies } = await r.json();
  const remplir = (id, liste, enAttente, vide) =>
    $(id).replaceChildren(...(liste.length ? liste.map((c) => carte(c, enAttente)) : [el("p", "vide", vide)]));
  $("#nb-attente").textContent = attente.length ? `(${attente.length})` : "";
  remplir("#attente", attente, true, "Rien à valider pour le moment.");
  remplir("#publies", publies, false, "Aucun commentaire en ligne.");
}

$("#login-btn").addEventListener("click", async () => {
  try {
    const attente = login();
    connexion("Terminez la connexion dans la fenêtre de GitHub qui vient de s'ouvrir.");
    await attente;
    await charger();
  } catch (e) { connexion(e.message); }
});

if (getToken()) charger(); else connexion();
