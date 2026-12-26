// =====================================================================
// requetes_metier.js : 20 requêtes métier (projet n°20 - Réclamations citoyennes)
// Prérequis : 01_creation.js puis donnees_test.js
// Exécution : mongosh < requetes_metier.js   (s'exécute dans l'ordre, sans erreur)
//
// Couverture : CRUD (Q1-Q5) | Recherche (Q6-Q9) | Imbriqués/tableaux (Q10-Q11)
//              $lookup (Q12-Q13) | Agrégation (Q14-Q17) | Performance (Q18)
//              Sécurité (Q19-Q20)
// =====================================================================
(function () {
  const dbr = db.getSiblingDB("reclamations_citoyennes");

  function Q(n, cas, besoin) {
    print("\n==================================================================");
    print("Q" + n + " [" + cas + "] " + besoin);
    print("------------------------------------------------------------------");
  }

  const fatima = dbr.users.findOne({ email: "fatima.benali@exemple.ma" });
  const agentVoirie = dbr.users.findOne({ email: "rachid.naciri@commune.ma" });
  const agentEclairage = dbr.users.findOne({ email: "sanaa.lamrani@commune.ma" });

  // ===================================================================
  // CRUD
  // ===================================================================

  // Q1 - insertOne
  Q(1, "CRUD - insertOne / Citoyen : déposer une réclamation",
    "Fatima signale un nid-de-poule ; l'IA a déjà prédit la catégorie et l'urgence.");
  const r1 = dbr.claims.insertOne({
    reference: "REC-2026-0031",
    titre: "Nid-de-poule rue Oued Fès",
    description: "Un nid-de-poule profond devant la pharmacie, dangereux pour les cyclistes.",
    categorie: "voirie", urgence: "moyenne", statut: "nouvelle", quartier: "Agdal",
    citoyen_id: fatima._id, agent_id: null,
    localisation: { type: "Point", coordinates: [-6.8492, 33.9935] },
    photos: [],
    historique: [{ statut: "nouvelle", date: new Date(), par: fatima._id, note: "Réclamation déposée" }],
    ia: { categorie_predite: "voirie", confiance: 0.91, urgence_estimee: "moyenne",
          doublon_de: null, score_similarite: null },
    nb_soutiens: NumberInt(0),
    date_creation: new Date(), date_resolution: null
  });
  printjson(r1);
  const idQ1 = r1.insertedId;

  // Q2 - insertMany
  Q(2, "CRUD - insertMany / Agent + Citoyen : commenter une réclamation",
    "Un agent et la citoyenne ajoutent deux commentaires sur la réclamation REC-2026-0031.");
  printjson(dbr.comments.insertMany([
    { claim_id: idQ1, auteur_id: agentVoirie._id, texte: "Réclamation reçue, une équipe passera sous 48 h.", date: new Date() },
    { claim_id: idQ1, auteur_id: fatima._id, texte: "Merci, le trou s'agrandit un peu chaque jour.", date: new Date() }
  ]));

  // Q3 - updateOne ($set + $push)
  Q(3, "CRUD - updateOne ($set, $push) / Agent : prendre en charge",
    "L'agent éclairage prend en charge REC-2026-0018 : statut 'en_cours' + trace dans l'historique.");
  printjson(dbr.claims.updateOne(
    { reference: "REC-2026-0018" },
    { $set: { statut: "en_cours", agent_id: agentEclairage._id },
      $push: { historique: { statut: "en_cours", date: new Date(), par: agentEclairage._id,
                             note: "Prise en charge par le service éclairage" } } }
  ));

  // Q4 - updateMany ($set + $push)
  Q(4, "CRUD - updateMany ($set, $push) / Admin : affecter en masse",
    "L'administrateur affecte à l'agent voirie toutes les réclamations 'nouvelle' non assignées de voirie/signalisation.");
  printjson(dbr.claims.updateMany(
    { statut: "nouvelle", agent_id: null, categorie: { $in: ["voirie", "signalisation"] } },
    { $set: { statut: "en_cours", agent_id: agentVoirie._id },
      $push: { historique: { statut: "en_cours", date: new Date(), par: agentVoirie._id,
                             note: "Affectation automatique par l'administrateur" } } }
  ));

  // Q5 - $inc (soutiens) puis deleteOne
  Q(5, "CRUD - updateOne ($inc) + deleteOne / Citoyen : soutenir puis retirer",
    "Un citoyen soutient REC-2026-0014 ($inc), puis Fatima retire sa réclamation de test REC-2026-0031 (deleteOne).");
  printjson(dbr.claims.updateOne({ reference: "REC-2026-0014" }, { $inc: { nb_soutiens: 1 } }));
  printjson(dbr.comments.deleteMany({ claim_id: idQ1 }));
  printjson(dbr.claims.deleteOne({ reference: "REC-2026-0031" }));

  // ===================================================================
  // RECHERCHE
  // ===================================================================

  // Q6 - filtres combinés
  Q(6, "Recherche - $and/$or/$in/$gte, projection, tri, limite / Agent",
    "Lister les 5 réclamations ouvertes (nouvelle/en_cours) de voirie ou assainissement, urgentes, les plus récentes d'abord.");
  printjson(dbr.claims.find(
    { $and: [
        { statut: { $in: ["nouvelle", "en_cours"] } },
        { categorie: { $in: ["voirie", "assainissement"] } },
        { $or: [{ urgence: "elevee" }, { nb_soutiens: { $gte: 2 } }] }
    ] },
    { _id: 0, reference: 1, titre: 1, categorie: 1, urgence: 1, statut: 1, quartier: 1, date_creation: 1 }
  ).sort({ date_creation: -1 }).limit(5).toArray());

  // Q7 - recherche plein texte
  Q(7, "Recherche - $text (index texte) / Citoyen",
    "Rechercher les réclamations qui parlent de 'lampadaire' et les classer par pertinence.");
  printjson(dbr.claims.find(
    { $text: { $search: "lampadaire" } },
    { _id: 0, reference: 1, titre: 1, statut: 1, score: { $meta: "textScore" } }
  ).sort({ score: { $meta: "textScore" } }).limit(5).toArray());

  // Q8 - réclamations d'un citoyen
  Q(8, "Recherche - filtre + tri + projection / Citoyen : mon suivi",
    "Fatima consulte ses 5 dernières réclamations et leur statut.");
  printjson(dbr.claims.find(
    { citoyen_id: fatima._id },
    { _id: 0, reference: 1, titre: 1, statut: 1, date_creation: 1 }
  ).sort({ date_creation: -1 }).limit(5).toArray());

  // Q9 - recherche géospatiale
  Q(9, "Recherche - $near (index 2dsphere) / Agent : réclamations proches",
    "Trouver les réclamations situées à moins de 1 km d'un point de l'avenue Hassan II.");
  printjson(dbr.claims.find(
    { localisation: { $near: { $geometry: { type: "Point", coordinates: [-6.8326, 34.0209] }, $maxDistance: 1000 } } },
    { _id: 0, reference: 1, titre: 1, quartier: 1 }
  ).limit(5).toArray());

  // ===================================================================
  // DOCUMENTS IMBRIQUES ET TABLEAUX
  // ===================================================================

  // Q10 - $elemMatch + sous-document
  Q(10, "Imbriqués - $elemMatch sur tableau + sous-document ia / Admin",
    "Réclamations passées 'en_cours' depuis le 1er décembre 2026 ET dont l'IA estime l'urgence élevée.");
  printjson(dbr.claims.find(
    { historique: { $elemMatch: { statut: "en_cours", date: { $gte: new Date("2026-12-01") } } },
      "ia.urgence_estimee": "elevee" },
    { _id: 0, reference: 1, titre: 1, "ia.urgence_estimee": 1, "ia.confiance": 1 }
  ).limit(8).toArray());

  // Q11 - mise à jour dans un tableau (arrayFilters)
  Q(11, "Imbriqués - mise à jour d'un élément de tableau (arrayFilters) / Agent",
    "Ajouter une précision sur l'étape 'en_cours' de l'historique de REC-2026-0014.");
  printjson(dbr.claims.updateOne(
    { reference: "REC-2026-0014" },
    { $set: { "historique.$[h].note": "Prise en charge - passage du rouleau compresseur prévu jeudi" } },
    { arrayFilters: [{ "h.statut": "en_cours" }] }
  ));
  printjson(dbr.claims.findOne({ reference: "REC-2026-0014" }, { _id: 0, reference: 1, historique: 1 }));

  // ===================================================================
  // RELATIONS ($lookup)
  // ===================================================================

  // Q12 - $lookup claims -> users (citoyen + agent)
  Q(12, "Relations - $lookup x2 / Agent : tableau de suivi",
    "Lister les réclamations en cours avec le nom du citoyen déclarant et de l'agent responsable.");
  printjson(dbr.claims.aggregate([
    { $match: { statut: "en_cours" } },
    { $lookup: { from: "users", localField: "citoyen_id", foreignField: "_id", as: "citoyen" } },
    { $lookup: { from: "users", localField: "agent_id", foreignField: "_id", as: "agent" } },
    { $unwind: "$citoyen" },
    { $unwind: { path: "$agent", preserveNullAndEmptyArrays: true } },
    { $project: { _id: 0, reference: 1, titre: 1, urgence: 1, citoyen: "$citoyen.nom", agent: "$agent.nom", service: "$agent.service" } },
    { $sort: { reference: 1 } },
    { $limit: 8 }
  ]).toArray());

  // Q13 - $lookup claims -> comments
  Q(13, "Relations - $lookup + $size / Citoyen : fil de discussion",
    "Afficher, pour les réclamations de Fatima, le nombre de commentaires reçus.");
  printjson(dbr.claims.aggregate([
    { $match: { citoyen_id: fatima._id } },
    { $lookup: { from: "comments", localField: "_id", foreignField: "claim_id", as: "commentaires" } },
    { $project: { _id: 0, reference: 1, titre: 1, statut: 1, nb_commentaires: { $size: "$commentaires" } } },
    { $sort: { reference: 1 } }
  ]).toArray());

  // ===================================================================
  // AGREGATION (tableau de bord)
  // ===================================================================

  // Q14 - $group + $sort
  Q(14, "Agrégation - $group, $sort / Admin : réclamations par catégorie et urgence",
    "Tableau de bord : nombre de réclamations par catégorie, avec la part urgente.");
  printjson(dbr.claims.aggregate([
    { $group: { _id: "$categorie", total: { $sum: 1 },
                urgentes: { $sum: { $cond: [{ $eq: ["$urgence", "elevee"] }, 1, 0] } } } },
    { $project: { _id: 0, categorie: "$_id", total: 1, urgentes: 1,
                  pct_urgentes: { $round: [{ $multiply: [{ $divide: ["$urgentes", "$total"] }, 100] }, 1] } } },
    { $sort: { total: -1 } }
  ]).toArray());

  // Q15 - délai moyen de résolution
  Q(15, "Agrégation - $match, $project ($dateDiff), $group / Admin : délais",
    "Délai moyen de résolution (en jours) par catégorie, sur les réclamations résolues.");
  printjson(dbr.claims.aggregate([
    { $match: { statut: "resolue", date_resolution: { $ne: null } } },
    { $project: { categorie: 1,
                  jours: { $dateDiff: { startDate: "$date_creation", endDate: "$date_resolution", unit: "day" } } } },
    { $group: { _id: "$categorie", delai_moyen: { $avg: "$jours" }, nb: { $sum: 1 } } },
    { $project: { _id: 0, categorie: "$_id", delai_moyen: { $round: ["$delai_moyen", 1] }, nb: 1 } },
    { $sort: { delai_moyen: -1 } }
  ]).toArray());

  // Q16 - satisfaction ($lookup + $unwind + $group)
  Q(16, "Agrégation - $lookup, $unwind, $group / Admin : satisfaction",
    "Note moyenne des citoyens par catégorie de réclamation, avec le nombre d'évaluations.");
  printjson(dbr.ratings.aggregate([
    { $lookup: { from: "claims", localField: "claim_id", foreignField: "_id", as: "claim" } },
    { $unwind: "$claim" },
    { $group: { _id: "$claim.categorie", note_moyenne: { $avg: "$note" }, nb_avis: { $sum: 1 } } },
    { $project: { _id: 0, categorie: "$_id", note_moyenne: { $round: ["$note_moyenne", 2] }, nb_avis: 1 } },
    { $sort: { note_moyenne: -1 } }
  ]).toArray());

  // Q17 - quartiers et doublons détectés par l'IA
  Q(17, "Agrégation - $match, $group, $sort / Admin : doublons détectés par l'IA",
    "Combien de réclamations l'IA a-t-elle identifiées comme doublons, par quartier ?");
  printjson(dbr.claims.aggregate([
    { $match: { "ia.doublon_de": { $ne: null } } },
    { $group: { _id: "$quartier", doublons: { $sum: 1 }, similarite_moyenne: { $avg: "$ia.score_similarite" } } },
    { $project: { _id: 0, quartier: "$_id", doublons: 1, similarite_moyenne: { $round: ["$similarite_moyenne", 2] } } },
    { $sort: { doublons: -1 } }
  ]).toArray());

  // ===================================================================
  // PERFORMANCE : index + explain() avant / après
  // ===================================================================
  Q(18, "Performance - createIndex + explain() avant/après / Agent",
    "Recherche fréquente : réclamations urgentes d'un quartier. Comparer les plans avant et après index.");

  try { dbr.claims.dropIndex("quartier_1_urgence_1"); } catch (e) { /* index absent : normal */ }

  function resume(label) {
    const ex = dbr.claims.find({ quartier: "Hassan", urgence: "elevee" }).explain("executionStats");
    const plan = JSON.stringify(ex.queryPlanner.winningPlan);
    const stage = plan.includes("IXSCAN") ? "IXSCAN (index)" : "COLLSCAN (parcours complet)";
    const st = ex.executionStats;
    print(label + " -> plan : " + stage + " | documents examinés : " + st.totalDocsExamined +
          " | clés examinées : " + st.totalKeysExamined + " | retournés : " + st.nReturned +
          " | temps : " + st.executionTimeMillis + " ms");
  }
  resume("AVANT index");
  dbr.claims.createIndex({ quartier: 1, urgence: 1 });
  resume("APRES index");

  // ===================================================================
  // SECURITE
  // ===================================================================

  // Q19 - détection de force brute
  Q(19, "Sécurité - journalisation ($match, $group) / Admin : tentatives suspectes",
    "Repérer les comptes/IP avec au moins 3 connexions échouées (suspicion de force brute).");
  printjson(dbr.access_logs.aggregate([
    { $match: { action: "login", succes: false } },
    { $group: { _id: { email: "$email", ip: "$ip" }, echecs: { $sum: 1 },
                premiere: { $min: "$date" }, derniere: { $max: "$date" } } },
    { $match: { echecs: { $gte: 3 } } },
    { $project: { _id: 0, email: "$_id.email", ip: "$_id.ip", echecs: 1, premiere: 1, derniere: 1 } },
    { $sort: { echecs: -1 } }
  ]).toArray());

  // Q20 - accès selon le rôle
  Q(20, "Sécurité - droits selon le rôle / Agent : périmètre d'un agent",
    "Un agent ne voit que les réclamations des catégories rattachées à son service (agent éclairage).");
  const catsService = dbr.categories.find({ service: agentEclairage.service }).toArray().map(c => c.code);
  print("Service : " + agentEclairage.service + " -> catégories autorisées : " + catsService.join(", "));
  printjson(dbr.claims.find(
    { categorie: { $in: catsService } },
    { _id: 0, reference: 1, titre: 1, categorie: 1, statut: 1 }
  ).sort({ reference: 1 }).limit(6).toArray());
  print("Tentative d'un citoyen d'accéder à la vue admin -> refusée et journalisée (voir access_logs, action 'acces_refuse') :");
  printjson(dbr.access_logs.find({ action: "acces_refuse" }, { _id: 0, email: 1, action: 1, date: 1 }).toArray());

  print("\n=== Fin : 20 requêtes exécutées ===");
})();
