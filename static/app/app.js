// Page « Ajouter une recette » (PWA) — état, navigation, autosave, envoi.
// Visiteur : la recette part dans la file de relecture (netlify/functions/recettes.mjs).
// Relecteur connecté à GitHub : elle est publiée directement.

import { saveDraft, loadDraft, clearDraft } from "./db.js";
import { compressImage, blobToBase64 } from "./images.js";
import { getToken, login, checkAccess, clearToken } from "./auth.js";
import { slugify, uniqueSlug, publishRecipe, CATEGORIES } from "./github.js";

const $ = (sel) => document.querySelector(sel);

const AUTHOR_KEY = "tlc_author";

function emptyState() {
  return {
    title: "",
    category: "",
    difficulty: "Facile",
    cost: "Bon Marché",
    prep_time: "",
    cook_time: "",
    serves: "",
    tags: [],
    author: localStorage.getItem(AUTHOR_KEY) || "",
    mainPhoto: null, // Blob
    ingredients: [],
    steps: [], // { text, photos: [Blob] }
    tips: [],
    wine_pairing: "",
    draft: false,
  };
}

let state = emptyState();
let relecteur = false;

const mauvaisePhoto = () => alert("Cette photo n'a pas pu être lue. Essayez-en une autre, au format JPEG par exemple.");
let currentStep = 0;
const STEP_COUNT = 5;

// Les URLs d'aperçu sont créées une fois par Blob.
const blobUrls = new WeakMap();
function urlFor(blob) {
  if (!blobUrls.has(blob)) blobUrls.set(blob, URL.createObjectURL(blob));
  return blobUrls.get(blob);
}

/* ----- Autosave ----- */

let saveTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDraft(state).catch(() => {}), 800);
}

/* ----- Navigation ----- */

function showStep(n) {
  // Texte tapé sans appuyer sur « Ajouter » : on ne le perd pas.
  ajoutsEnAttente.forEach((add) => add());
  currentStep = n;
  document.querySelectorAll(".step").forEach((s) => {
    s.hidden = s.dataset.step !== String(n);
  });
  document.querySelectorAll(".step-dot").forEach((d, i) => {
    d.classList.toggle("active", i === n);
    d.classList.toggle("done", i < n);
  });
  $("#nav-prev").style.visibility = n === 0 ? "hidden" : "visible";
  $("#nav-next").style.visibility = n === STEP_COUNT - 1 ? "hidden" : "visible";
  $("#nav-bar").hidden = false;
  $("#stepper").hidden = false;
  if (n === STEP_COUNT - 1) renderSummary();
  window.scrollTo(0, 0);
}

function showProgressScreen() {
  document.querySelectorAll(".step").forEach((s) => {
    s.hidden = s.dataset.step !== "progress";
  });
  $("#nav-bar").hidden = true;
  $("#stepper").hidden = true;
  window.scrollTo(0, 0);
}

/* ----- Rendu des listes ----- */

function makeItemRow(text, list, index, rerender) {
  const row = $("#tpl-item-row").content.firstElementChild.cloneNode(true);
  row.querySelector(".item-text").textContent = text;
  const [up, down, del] = row.querySelectorAll(".item-actions button");
  up.disabled = index === 0;
  down.disabled = index === list.length - 1;
  up.onclick = () => { [list[index - 1], list[index]] = [list[index], list[index - 1]]; rerender(); scheduleSave(); };
  down.onclick = () => { [list[index + 1], list[index]] = [list[index], list[index + 1]]; rerender(); scheduleSave(); };
  del.onclick = () => { list.splice(index, 1); rerender(); scheduleSave(); };
  return row;
}

function renderIngredients() {
  const ul = $("#ingredients-list");
  ul.replaceChildren(...state.ingredients.map((t, i) => makeItemRow(t, state.ingredients, i, renderIngredients)));
}

function renderTips() {
  const ul = $("#tips-list");
  ul.replaceChildren(...state.tips.map((t, i) => makeItemRow(t, state.tips, i, renderTips)));
}

function renderTags() {
  const box = $("#tags-list");
  box.replaceChildren(
    ...state.tags.map((tag, i) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = tag;
      const del = document.createElement("button");
      del.textContent = "✕";
      del.setAttribute("aria-label", `Supprimer ${tag}`);
      del.onclick = () => { state.tags.splice(i, 1); renderTags(); scheduleSave(); };
      chip.appendChild(del);
      return chip;
    })
  );
}

function renderMainPhoto() {
  const hasPhoto = !!state.mainPhoto;
  $("#main-photo-btn").hidden = hasPhoto;
  $("#main-photo-preview").hidden = !hasPhoto;
  if (hasPhoto) $("#main-photo-preview img").src = urlFor(state.mainPhoto);
}

function autoGrow(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = textarea.scrollHeight + "px";
}

function renderSteps() {
  const ol = $("#steps-list");
  ol.replaceChildren(
    ...state.steps.map((step, i) => {
      const card = $("#tpl-step-card").content.firstElementChild.cloneNode(true);
      card.querySelector(".step-num").textContent = `Étape ${i + 1}`;

      const [up, down, del] = card.querySelectorAll(".item-actions button");
      up.disabled = i === 0;
      down.disabled = i === state.steps.length - 1;
      up.onclick = () => { [state.steps[i - 1], state.steps[i]] = [state.steps[i], state.steps[i - 1]]; renderSteps(); scheduleSave(); };
      down.onclick = () => { [state.steps[i + 1], state.steps[i]] = [state.steps[i], state.steps[i + 1]]; renderSteps(); scheduleSave(); };
      del.onclick = () => { state.steps.splice(i, 1); renderSteps(); scheduleSave(); };

      const ta = card.querySelector("textarea");
      ta.value = step.text;
      ta.oninput = () => { step.text = ta.value; autoGrow(ta); scheduleSave(); };
      requestAnimationFrame(() => autoGrow(ta));

      const photosBox = card.querySelector(".step-photos");
      photosBox.replaceChildren(
        ...step.photos.map((blob, j) => {
          const thumb = $("#tpl-step-thumb").content.firstElementChild.cloneNode(true);
          thumb.querySelector("img").src = urlFor(blob);
          thumb.querySelector(".thumb-del").onclick = () => {
            step.photos.splice(j, 1);
            renderSteps();
            scheduleSave();
          };
          return thumb;
        })
      );

      const fileInput = card.querySelector(".step-photo-add input");
      fileInput.onchange = async () => {
        const file = fileInput.files[0];
        fileInput.value = "";
        if (!file) return;
        try { step.photos.push(await compressImage(file)); } catch { return mauvaisePhoto(); }
        renderSteps();
        scheduleSave();
      };
      return card;
    })
  );
}

function renderSummary() {
  const photoCount = (state.mainPhoto ? 1 : 0) + state.steps.reduce((n, s) => n + s.photos.length, 0);
  const cat = CATEGORIES[state.category] || "—";
  $("#summary").innerHTML =
    `<strong>${escapeHtml(state.title) || "(sans titre)"}</strong> · ${cat}<br>` +
    `${state.ingredients.length} ingrédient(s) · ${state.steps.length} étape(s) · ${photoCount} photo(s)` +
    (relecteur && state.draft ? "<br>Sera enregistrée comme <strong>brouillon</strong>." : "");
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function renderAll() {
  $("#f-title").value = state.title;
  $("#f-category").value = state.category;
  $("#f-prep").value = state.prep_time;
  $("#f-cook").value = state.cook_time;
  $("#f-serves").value = state.serves;
  $("#f-author").value = state.author;
  $("#f-wine").value = state.wine_pairing;
  $("#f-draft").checked = state.draft;
  document.querySelectorAll("#f-difficulty button").forEach((b) =>
    b.classList.toggle("active", b.dataset.value === state.difficulty));
  document.querySelectorAll("#f-cost button").forEach((b) =>
    b.classList.toggle("active", b.dataset.value === state.cost));
  renderTags();
  renderMainPhoto();
  renderIngredients();
  renderSteps();
  renderTips();
}

/* ----- Câblage des champs ----- */

function bindText(sel, key) {
  $(sel).addEventListener("input", (e) => { state[key] = e.target.value; scheduleSave(); });
}

function bindSegmented(sel, key) {
  $(sel).addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state[key] = btn.dataset.value;
    $(sel).querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    scheduleSave();
  });
}

// « cle » et non la liste : state est remplacé à la reprise d'un brouillon.
const ajoutsEnAttente = [];
function bindAddRow(inputSel, btnSel, cle, rerender) {
  const add = () => {
    const input = $(inputSel);
    const value = input.value.trim();
    if (!value) return;
    state[cle].push(value);
    input.value = "";
    rerender();
    scheduleSave();
  };
  ajoutsEnAttente.push(add);
  $(btnSel).addEventListener("click", () => { add(); $(inputSel).focus(); });
  $(inputSel).addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); add(); }
  });
}

async function updateSlugPreview() {
  const preview = $("#slug-preview");
  if (!relecteur || !state.title.trim() || !state.category) { preview.hidden = true; return; }
  const base = slugify(state.title);
  preview.hidden = false;
  preview.classList.remove("slug-taken");
  preview.textContent = `→ toutelacuisine.com/recettes/${state.category}/${base}/`;
  try {
    const slug = await uniqueSlug(state.title, state.category);
    if (slug !== base) {
      preview.classList.add("slug-taken");
      preview.textContent = `Une recette « ${base} » existe déjà — celle-ci sera publiée en « ${slug} ».`;
    }
  } catch { /* hors-ligne ou token absent : l'aperçu simple suffit */ }
}

function wireForm() {
  bindText("#f-title", "title");
  $("#f-title").addEventListener("blur", updateSlugPreview);
  $("#f-category").addEventListener("change", (e) => {
    state.category = e.target.value;
    scheduleSave();
    updateSlugPreview();
  });
  bindSegmented("#f-difficulty", "difficulty");
  bindSegmented("#f-cost", "cost");
  bindText("#f-prep", "prep_time");
  bindText("#f-cook", "cook_time");
  bindText("#f-serves", "serves");
  bindText("#f-wine", "wine_pairing");
  $("#f-author").addEventListener("input", (e) => {
    state.author = e.target.value;
    localStorage.setItem(AUTHOR_KEY, e.target.value);
    scheduleSave();
  });
  $("#f-draft").addEventListener("change", (e) => {
    state.draft = e.target.checked;
    renderSummary();
    scheduleSave();
  });

  bindAddRow("#f-tag", "#tag-add", "tags", renderTags);
  bindAddRow("#f-ingredient", "#ingredient-add", "ingredients", renderIngredients);
  bindAddRow("#f-tip", "#tip-add", "tips", renderTips);

  // Photo principale
  $("#main-photo-btn").addEventListener("click", () => $("#f-main-photo").click());
  $("#f-main-photo").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try { state.mainPhoto = await compressImage(file); } catch { return mauvaisePhoto(); }
    renderMainPhoto();
    scheduleSave();
  });
  $("#main-photo-preview .photo-remove").addEventListener("click", () => {
    state.mainPhoto = null;
    renderMainPhoto();
    scheduleSave();
  });

  $("#step-add").addEventListener("click", () => {
    state.steps.push({ text: "", photos: [] });
    renderSteps();
    scheduleSave();
    $("#steps-list .step-card:last-child textarea").focus();
  });

  // Navigation
  $("#nav-prev").addEventListener("click", () => showStep(Math.max(0, currentStep - 1)));
  $("#nav-next").addEventListener("click", () => showStep(Math.min(STEP_COUNT - 1, currentStep + 1)));
  $("#stepper").addEventListener("click", (e) => {
    const dot = e.target.closest("[data-goto]");
    if (dot) showStep(Number(dot.dataset.goto));
  });

  $("#publish-btn").addEventListener("click", publish);
  $("#new-recipe-btn").addEventListener("click", () => {
    state = emptyState();
    renderAll();
    $("#f-accord").checked = false;
    $("#success-box").hidden = true;
    $("#progress-box").hidden = false;
    showStep(0);
  });
}

/* ----- Publication ----- */

function validate() {
  const problems = [];
  if (!state.title.trim()) problems.push("le titre");
  if (!state.category) problems.push("la catégorie");
  if (!state.ingredients.length) problems.push("au moins un ingrédient");
  state.steps = state.steps.filter((s) => s.text.trim() || s.photos.length);
  if (!state.steps.length) problems.push("au moins une étape");
  if (!relecteur) {
    if (state.author.trim().length < 2) problems.push("votre prénom ou pseudo");
    if (!$("#f-accord").checked) problems.push("la case d'accord à cocher");
  }
  return problems;
}

// Envoi d'un visiteur. Une fonction Netlify reçoit 6 Mo au plus : si les photos
// sont trop lourdes ensemble, on les réduit davantage.
const MAX_PHOTOS = 3_000_000;
async function proposerRecette() {
  let photos = [state.mainPhoto, ...state.steps.flatMap((s) => s.photos)];
  const poids = () => photos.reduce((n, b) => n + (b?.size ?? 0), 0);
  for (const bord of [1000, 700])
    if (poids() > MAX_PHOTOS) photos = await Promise.all(photos.map((b) => b && compressImage(b, bord)));
  if (poids() > MAX_PHOTOS) throw new Error("il y a trop de photos. Retirez-en quelques-unes.");
  const [mainPhoto, ...reste] = await Promise.all(photos.map((b) => b && blobToBase64(b)));
  const r = await fetch("/api/recettes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...state, mainPhoto, accord: $("#f-accord").checked, site: $("#f-site").value,
      steps: state.steps.map((s) => ({ text: s.text, photos: reste.splice(0, s.photos.length) })),
    }),
  });
  if (r.ok) return;
  throw new Error((await r.json().catch(() => ({}))).erreur || "réessayez dans un instant.");
}

async function publish() {
  const errorBox = $("#publish-error");
  errorBox.hidden = true;
  ajoutsEnAttente.forEach((add) => add());
  const problems = validate();
  if (problems.length) {
    errorBox.textContent = `Il manque : ${problems.join(", ")}.`;
    errorBox.hidden = false;
    return;
  }

  showProgressScreen();
  const progressText = $("#progress-text");
  try {
    let url = "";
    if (relecteur) ({ url } = await publishRecipe(state, (msg) => { progressText.textContent = msg; }));
    else {
      progressText.textContent = "Envoi de votre recette…";
      await proposerRecette();
    }
    clearTimeout(saveTimer);
    await clearDraft().catch(() => {});
    $("#progress-box").hidden = true;
    $("#success-box").hidden = false;
    $("#success-title").textContent = relecteur ? "Recette publiée !" : "Merci pour votre recette !";
    $("#success-text").textContent = !relecteur
      ? "Elle est bien arrivée. Elle paraîtra sur le site après relecture."
      : state.draft
        ? "Enregistrée comme brouillon — passez draft à false (Decap ou GitHub) pour la mettre en ligne."
        : "Le site est en cours de reconstruction : la recette sera en ligne d'ici 2 minutes.";
    $("#success-link").href = url;
    $("#success-link").textContent = url;
  } catch (e) {
    showStep(STEP_COUNT - 1);
    errorBox.textContent = `La recette n'a pas pu être envoyée : ${e instanceof TypeError ? "vérifiez votre connexion internet." : e.message} Rien n'est perdu, votre recette est gardée ici.`;
    errorBox.hidden = false;
  }
}

/* ----- Démarrage ----- */

function message(texte = "") {
  $("#login-error").textContent = texte;
  $("#login-error").hidden = !texte;
}

function changerRole(estRelecteur) {
  relecteur = estRelecteur;
  document.querySelectorAll("[data-relecteur], #comments-link").forEach((e) => { e.hidden = !relecteur; });
  document.querySelectorAll("[data-visiteur], #login-btn").forEach((e) => { e.hidden = relecteur; });
  if (!relecteur) $("#user-chip").hidden = true;
  $("#publish-btn").textContent = relecteur ? "Publier la recette" : "Envoyer ma recette";
  if (currentStep === STEP_COUNT - 1) renderSummary();
}

async function verifierAcces() {
  if (!getToken()) return changerRole(false);
  changerRole(true);
  try {
    const { login: ghLogin } = await checkAccess();
    const chip = $("#user-chip");
    chip.hidden = false;
    chip.textContent = `@${ghLogin}`;
  } catch (e) {
    if (e.code === "expired" || e.code === "forbidden") {
      clearToken();
      changerRole(false);
      message(e.code === "expired" ? "Votre connexion a expiré. Reconnectez-vous pour publier directement." : e.message);
    }
    return; // Erreur réseau : on laisse saisir, la publication réessaiera.
  }
  // Nombre de recettes et de commentaires à valider, sur le lien vers /moderation/.
  const headers = { Authorization: `Bearer ${getToken()}` };
  Promise.all(["commentaires", "recettes"].map((f) => fetch(`/api/${f}?moderation`, { headers }).then((r) => r.json())))
    .then((listes) => {
      const nombre = listes.reduce((n, { attente }) => n + (attente?.length ?? 0), 0);
      if (nombre) $("#comments-link").textContent = `Avis (${nombre})`;
    })
    .catch(() => {});
}

async function startApp() {
  verifierAcces();

  const draft = await loadDraft().catch(() => null);
  if (draft && (draft.title || draft.ingredients.length || draft.steps.length)) {
    const banner = $("#draft-banner");
    banner.hidden = false;
    $("#draft-resume").onclick = () => {
      state = { ...emptyState(), ...draft };
      renderAll();
      banner.hidden = true;
    };
    $("#draft-discard").onclick = () => {
      clearDraft();
      banner.hidden = true;
    };
  }

  renderAll();
  showStep(0);
}

$("#login-btn").addEventListener("click", async () => {
  try {
    const pending = login();
    message("Terminez la connexion dans la fenêtre de GitHub qui vient de s'ouvrir.");
    await pending;
    message();
    verifierAcces();
  } catch (e) {
    message(e.message);
  }
});

wireForm();
startApp();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }).catch(() => {});
}
