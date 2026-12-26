// =====================================================================
// donnees_volume.js : ajoute ~3000 réclamations réalistes (sur 12 mois)
//   pour montrer l'effet des index (Q18) et remplir le tableau de bord.
// Prérequis : 01_creation.js puis donnees_test.js
// Exécution : mongosh < donnees_volume.js        (rejouable : supprime l'ancien volume)
// ATTENTION : à lancer APRES requetes_metier.js, pas avant.
//   Les résultats attendus du rapport (Q1 à Q20) sont calculés sur les 30
//   réclamations de donnees_test.js. Pour revenir à ce jeu : rejouer donnees_test.js.
// =====================================================================
(function () {
  const dbr = db.getSiblingDB("reclamations_citoyennes");
  const N = 3000;
  const DAY = 86400000;
  const BASE = new Date("2026-12-15T08:00:00Z");

  // générateur pseudo-aléatoire déterministe : mêmes données à chaque exécution
  let seed = 20261215;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const pickW = (a, w) => { let r = rnd() * w.reduce((x, y) => x + y, 0); for (let i = 0; i < a.length; i++) { r -= w[i]; if (r < 0) return a[i]; } return a[a.length - 1]; };

  // nettoyage d'un précédent volume (références REC-2026-1001 et plus)
  const old = dbr.claims.find({ reference: { $regex: /^REC-2026-[1-9][0-9]{3}$/ } }, { _id: 1 }).toArray().map(d => d._id);
  if (old.length) {
    dbr.ratings.deleteMany({ claim_id: { $in: old } });
    dbr.comments.deleteMany({ claim_id: { $in: old } });
    dbr.claims.deleteMany({ _id: { $in: old } });
  }

  const cats = dbr.categories.find().toArray();
  const agents = dbr.users.find({ role: "agent" }).toArray();
  const citoyens = dbr.users.find({ role: "citoyen" }).toArray();
  if (!cats.length || !agents.length || !citoyens.length) { print("ERREUR : exécutez d'abord donnees_test.js"); quit(1); }
  const agentDe = {};
  cats.forEach(c => { agentDe[c.code] = agents.find(a => a.service === c.service) || agents[0]; });
  const delaiCible = {}; cats.forEach(c => { delaiCible[c.code] = c.delai_cible_jours; });

  const CENTRES = {
    "Agdal": [-6.8498, 33.9930], "Hassan": [-6.8326, 34.0209], "Océan": [-6.8480, 34.0300], "Souissi": [-6.8250, 33.9850],
    "Yacoub El Mansour": [-6.8800, 33.9970], "Takaddoum": [-6.8650, 34.0070], "Hay Riad": [-6.8750, 33.9650], "Médina": [-6.8360, 34.0310]
  };
  const QN = Object.keys(CENTRES);
  const QW = [14, 16, 9, 8, 10, 18, 9, 7];            // quartiers plus ou moins touchés

  const MODELES = {
    voirie: [["Nid-de-poule sur la chaussée", "Un trou dans la chaussée gêne la circulation et abîme les véhicules."],
             ["Trottoir dégradé", "Les dalles du trottoir sont cassées et dangereuses pour les piétons."]],
    signalisation: [["Panneau de signalisation endommagé", "Le panneau est tordu et n'est plus visible par les automobilistes."],
                    ["Feu tricolore défaillant", "Le feu reste bloqué et crée de la confusion au carrefour."]],
    eclairage: [["Lampadaire éteint dans la rue", "Le lampadaire ne fonctionne plus depuis plusieurs jours, la rue est sombre."],
                ["Éclairage défectueux près du parc", "Plusieurs lampes clignotent ou restent éteintes le soir."]],
    proprete: [["Déchets accumulés sur le trottoir", "Des sacs poubelle s'entassent et dégagent une mauvaise odeur."],
               ["Conteneur débordant", "Le conteneur n'est pas vidé assez souvent et déborde sur la voie."]],
    espaces_verts: [["Arbre dangereux au bord de la route", "Une branche menace de tomber sur les passants."],
                    ["Pelouse du jardin non entretenue", "L'herbe est très haute et le jardin public n'est plus entretenu."]],
    assainissement: [["Fuite d'eau sur la voie publique", "De l'eau s'écoule en continu d'une canalisation endommagée."],
                     ["Égout bouché et rue inondée", "L'égout est obstrué et l'eau sale envahit la rue."]]
  };
  const CAT_W = [24, 8, 22, 18, 8, 20];             // voirie, signalisation, éclairage, propreté, espaces verts, eau
  const CAT_CODES = ["voirie", "signalisation", "eclairage", "proprete", "espaces_verts", "assainissement"];
  const AVIS = ["Très rapide, merci", "Bon travail", "Parfait", "Un peu long mais résolu", "Excellent service", "Satisfait",
                "Correct", "Intervention efficace", "Trop de délai", "Moyen", "Très réactif", "Bien"];

  const claims = [], ratings = [], comments = [];
  for (let i = 0; i < N; i++) {
    const cat = pickW(CAT_CODES, CAT_W);
    const [t, d] = pick(MODELES[cat]);
    const q = pickW(QN, QW);
    const cit = pick(citoyens);
    // plus de dépôts récemment : la date tend vers aujourd'hui
    const jours = Math.floor(Math.pow(rnd(), 1.35) * 350) + 1;
    const created = new Date(BASE.getTime() - jours * DAY - Math.floor(rnd() * DAY));
    const urgence = pickW(["faible", "moyenne", "elevee"], [30, 45, 25]);
    let statut = jours > 20 ? pickW(["resolue", "rejetee", "en_cours"], [86, 8, 6])
               : jours > 5 ? pickW(["resolue", "en_cours", "nouvelle", "rejetee"], [45, 30, 20, 5])
                           : pickW(["nouvelle", "en_cours", "resolue"], [60, 28, 12]);
    const ag = agentDe[cat];
    const histo = [{ statut: "nouvelle", date: created, par: cit._id, note: "Réclamation déposée" }];
    let resolution = null, agent = null;
    if (statut !== "nouvelle") {
      agent = ag._id;
      histo.push({ statut: statut === "rejetee" ? "rejetee" : "en_cours", date: new Date(created.getTime() + DAY),
                   par: agent, note: statut === "rejetee" ? "Hors compétence communale" : "Prise en charge par le service concerné" });
    }
    if (statut === "resolue") {
      // durée proche du délai cible, avec dépassements fréquents pour les catégories lentes
      const dur = Math.max(1, Math.round(delaiCible[cat] * (0.3 + rnd() * 1.2)));
      resolution = new Date(created.getTime() + dur * DAY);
      if (resolution > BASE) { resolution = new Date(BASE.getTime() - 3600000); }
      histo.push({ statut: "resolue", date: resolution, par: agent, note: "Intervention terminée" });
    }
    const c = CENTRES[q];
    const _id = new ObjectId();
    claims.push({
      _id,
      reference: "REC-2026-" + String(1001 + i),
      titre: t + " (" + q + ")", description: d,
      categorie: cat, urgence, statut, quartier: q,
      citoyen_id: cit._id, agent_id: agent,
      localisation: { type: "Point", coordinates: [Number((c[0] + (rnd() - 0.5) * 0.012).toFixed(5)), Number((c[1] + (rnd() - 0.5) * 0.010).toFixed(5))] },
      photos: [], historique: histo,
      ia: { categorie_predite: cat, confiance: Number((0.6 + rnd() * 0.38).toFixed(2)), urgence_estimee: urgence, doublon_de: null, score_similarite: null },
      nb_soutiens: NumberInt(0),
      date_creation: created, date_resolution: resolution
    });
    if (statut === "resolue" && rnd() < 0.6) {
      const note = pickW([5, 4, 3, 2, 1], [38, 32, 16, 9, 5]);
      ratings.push({ claim_id: _id, citoyen_id: cit._id, note, commentaire: pick(AVIS),
                     date: new Date(resolution.getTime() + DAY) });
    }
    if (agent && rnd() < 0.5) {
      comments.push({ claim_id: _id, auteur_id: agent, texte: "Votre demande est prise en charge par notre équipe.",
                      date: new Date(created.getTime() + DAY + 3600000) });
    }
  }
  dbr.claims.insertMany(claims);
  dbr.ratings.insertMany(ratings);
  dbr.comments.insertMany(comments);

  print("Volume inséré : " + claims.length + " réclamations, " + ratings.length + " évaluations, " + comments.length + " commentaires");
  print("Total en base : claims = " + dbr.claims.countDocuments() + " | ratings = " + dbr.ratings.countDocuments());

  // ---- démonstration de l'index (même requête que Q18) ----
  try { dbr.claims.dropIndex("quartier_1_urgence_1"); } catch (e) { /* absent */ }
  function resume(label) {
    const ex = dbr.claims.find({ quartier: "Hassan", urgence: "elevee" }).explain("executionStats");
    const stage = JSON.stringify(ex.queryPlanner.winningPlan).includes("IXSCAN") ? "IXSCAN (index)" : "COLLSCAN (parcours complet)";
    const st = ex.executionStats;
    print(label + " -> " + stage + " | documents examinés : " + st.totalDocsExamined + " | clés examinées : " + st.totalKeysExamined +
          " | retournés : " + st.nReturned + " | temps : " + st.executionTimeMillis + " ms");
  }
  resume("AVANT index");
  dbr.claims.createIndex({ quartier: 1, urgence: 1 });
  resume("APRES index");
})();
