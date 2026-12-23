// Relecture des commentaires (voir netlify/functions/commentaires.mjs).
import { getToken, login, clearToken } from "/app/auth.js";

const $ = (s) => document.querySelector(s);
const API = "/api/commentaires?moderation";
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

async function charger() {
  const r = await fetch(API, { headers: entetes() }).catch(() => null);
  if (r?.status === 403) {
    clearToken();
    return connexion("Connexion expirée, ou compte GitHub sans droit d'écriture sur le site. Reconnectez-vous.");
  }
  $("#login-screen").hidden = true;
  $("#page").hidden = false;
  if (!r?.ok) { $("#etat").textContent = "Impossible de charger les commentaires. Rechargez la page."; return; }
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
