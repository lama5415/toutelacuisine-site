// Formulaire « Proposer une recette » (voir netlify/functions/recettes.mjs).
import { compressImage, blobToBase64 } from "/app/images.js";

const $ = (s) => document.querySelector(s);
const form = $(".proposer-form");
const retour = $(".proposer-message");
const cadre = $(".proposer-photo");
const BROUILLON = "tlc-proposition";
let photo = null;

const texte = () => {
  const d = Object.fromEntries(new FormData(form));
  delete d.site;
  delete d.accord;
  return d;
};

// Le texte est gardé dans ce navigateur jusqu'à l'envoi, au cas où la page se ferme.
form.addEventListener("input", () => {
  try { localStorage.setItem(BROUILLON, JSON.stringify(texte())); } catch { /* navigation privée */ }
});
try {
  for (const [nom, valeur] of Object.entries(JSON.parse(localStorage.getItem(BROUILLON)) ?? {}))
    if (form.elements[nom]) form.elements[nom].value = valeur;
} catch { /* rien à reprendre */ }

function montrerPhoto(blob) {
  photo = blob;
  const img = cadre.querySelector("img");
  if (img.src) URL.revokeObjectURL(img.src);
  if (blob) img.src = URL.createObjectURL(blob); else img.removeAttribute("src");
  cadre.hidden = !blob;
}
$("#r-photo").addEventListener("change", async (e) => {
  const fichier = e.target.files[0];
  if (!fichier) return;
  retour.textContent = "";
  try { montrerPhoto(await compressImage(fichier)); } catch {
    montrerPhoto(null);
    e.target.value = "";
    retour.textContent = "Cette photo n'a pas pu être lue. Essayez-en une autre, au format JPEG par exemple.";
  }
});
cadre.querySelector("button").addEventListener("click", () => { montrerPhoto(null); $("#r-photo").value = ""; });

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const bouton = form.querySelector(".btn");
  bouton.disabled = true;
  retour.textContent = "Envoi de votre recette…";
  const echec = "La recette n'a pas pu être envoyée. Votre texte est gardé : réessayez dans un instant.";
  try {
    const r = await fetch("/api/recettes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...texte(), site: form.elements.site.value, accord: form.elements.accord.checked, photo: photo && await blobToBase64(photo) }),
    });
    const reponse = await r.json().catch(() => ({}));
    if (r.ok) {
      form.reset();
      montrerPhoto(null);
      try { localStorage.removeItem(BROUILLON); } catch { /* navigation privée */ }
      form.hidden = true;
      $(".proposer-autre").hidden = false;
      retour.textContent = "Merci ! Votre recette est bien arrivée. Elle paraîtra sur le site après relecture.";
    } else retour.textContent = reponse.erreur || echec;
  } catch { retour.textContent = echec; }
  bouton.disabled = false;
  retour.focus();
});
$(".proposer-autre").addEventListener("click", (e) => {
  e.target.hidden = true;
  retour.textContent = "";
  form.hidden = false;
  $("#r-titre").focus();
});
form.hidden = false;
