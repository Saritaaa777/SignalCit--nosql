// =====================================================================
// donnees_test.js : jeu de données de test réaliste
//   6 catégories | 26 utilisateurs | 30 réclamations | 37+ commentaires
//   16 évaluations | 30 entrées de journal d'accès
// Prérequis : avoir exécuté 01_creation.js
// Exécution : mongosh < donnees_test.js
// Mot de passe de TOUS les comptes de test : Password123!
// =====================================================================
(function () {
  const dbr = db.getSiblingDB("reclamations_citoyennes");

  if (!dbr.getCollectionNames().includes("claims")) {
    print("ERREUR : exécutez d'abord 01_creation.js (création des collections).");
    quit(1);
  }
  ["users", "categories", "claims", "comments", "ratings", "access_logs"]
    .forEach(c => dbr[c].deleteMany({}));

  // hash bcrypt de "Password123!"
  const HASH = "$2b$10$OZcfcF7AGexkImb.kMq9f.yTILU6D4kL0V27j72f2qUjBPCfxJY2y";
  const DAY = 86400000;
  const BASE = new Date("2026-12-15T08:00:00Z");           // "aujourd'hui" fictif
  const ago = j => new Date(BASE.getTime() - j * DAY);

  // ------------------------------------------------------------ catégories
  dbr.categories.insertMany([
    { code: "voirie",        libelle: "Voirie et chaussées",        service: "Voirie",              delai_cible_jours: NumberInt(10) },
    { code: "signalisation", libelle: "Signalisation routière",     service: "Voirie",              delai_cible_jours: NumberInt(5)  },
    { code: "eclairage",     libelle: "Éclairage public",           service: "Éclairage public",    delai_cible_jours: NumberInt(7)  },
    { code: "proprete",      libelle: "Propreté et déchets",        service: "Propreté",            delai_cible_jours: NumberInt(3)  },
    { code: "espaces_verts", libelle: "Espaces verts",              service: "Espaces verts",       delai_cible_jours: NumberInt(14) },
    { code: "assainissement",libelle: "Eau et assainissement",      service: "Eau et assainissement", delai_cible_jours: NumberInt(2) }
  ]);

  // ------------------------------------------------------------ utilisateurs
  const QUARTIERS = ["Agdal", "Hassan", "Océan", "Souissi", "Yacoub El Mansour", "Takaddoum", "Hay Riad", "Médina"];

  const admin = { nom: "Administrateur Commune", email: "admin@commune.ma", mot_de_passe: HASH,
                  role: "admin", service: null, quartier: null, actif: true, date_inscription: ago(200) };

  const agents = [
    ["Rachid Naciri",    "rachid.naciri",    "Voirie"],
    ["Sanaa Lamrani",    "sanaa.lamrani",    "Éclairage public"],
    ["Brahim Cherkaoui", "brahim.cherkaoui", "Propreté"],
    ["Leila Mekouar",    "leila.mekouar",    "Espaces verts"],
    ["Said Guerraoui",   "said.guerraoui",   "Eau et assainissement"]
  ].map(([nom, loc, service], i) => ({
    nom, email: loc + "@commune.ma", mot_de_passe: HASH, role: "agent", service,
    quartier: null, actif: true, date_inscription: ago(180 - i)
  }));

  const citoyens = [
    ["Fatima Benali", "fatima.benali"], ["Youssef El Amrani", "youssef.elamrani"],
    ["Salma Chraibi", "salma.chraibi"], ["Omar Tazi", "omar.tazi"],
    ["Khadija Alaoui", "khadija.alaoui"], ["Mehdi Bennani", "mehdi.bennani"],
    ["Imane Idrissi", "imane.idrissi"], ["Hamza Fassi", "hamza.fassi"],
    ["Nadia Lahlou", "nadia.lahlou"], ["Anas Berrada", "anas.berrada"],
    ["Soukaina Mansouri", "soukaina.mansouri"], ["Reda Kettani", "reda.kettani"],
    ["Meryem Sebti", "meryem.sebti"], ["Ayoub Zniber", "ayoub.zniber"],
    ["Hajar Bouazza", "hajar.bouazza"], ["Karim Skalli", "karim.skalli"],
    ["Zineb Filali", "zineb.filali"], ["Walid Hajji", "walid.hajji"],
    ["Asmae Ouazzani", "asmae.ouazzani"], ["Tarik Benjelloun", "tarik.benjelloun"]
  ].map(([nom, loc], i) => ({
    nom, email: loc + "@exemple.ma", mot_de_passe: HASH, role: "citoyen", service: null,
    quartier: QUARTIERS[i % 8], actif: true, date_inscription: ago(150 - i * 3)
  }));

  dbr.users.insertMany([admin, ...agents, ...citoyens]);

  const U = {};
  dbr.users.find().forEach(u => { U[u.email] = u; });
  const agentIds = agents.map(a => U[a.email]._id);
  const citIds   = citoyens.map(c => U[c.email]._id);

  // ------------------------------------------------------------ réclamations
  // [titre, description, catégorie, urgence, statut, quartier, idx citoyen, idx agent|null, jours écoulés, durée résolution (j)]
  // agents : 0 voirie, 1 éclairage, 2 propreté, 3 espaces verts, 4 eau
  const T = [
    /* 0 */ ["Nid-de-poule dangereux avenue Fal Ould Oumeir", "Un trou profond au milieu de la chaussée, plusieurs voitures ont déjà été endommagées.", "voirie", "elevee", "resolue", "Agdal", 0, 0, 40, 5],
    /* 1 */ ["Lampadaire éteint rue Ibn Sina", "Le lampadaire devant le numéro 12 ne s'allume plus depuis une semaine, la rue est très sombre.", "eclairage", "moyenne", "resolue", "Agdal", 1, 1, 35, 4],
    /* 2 */ ["Déchets accumulés près du marché", "Des sacs poubelle s'entassent derrière le marché depuis plusieurs jours, forte odeur.", "proprete", "moyenne", "resolue", "Hassan", 2, 2, 30, 2],
    /* 3 */ ["Fuite d'eau importante sur le trottoir", "De l'eau jaillit d'une canalisation et coule sur le trottoir toute la journée.", "assainissement", "elevee", "resolue", "Hassan", 3, 4, 28, 1],
    /* 4 */ ["Arbre penché menaçant de tomber sur la route", "Un grand eucalyptus penche dangereusement après la tempête, il menace la circulation.", "espaces_verts", "elevee", "resolue", "Souissi", 4, 3, 25, 3],
    /* 5 */ ["Feu tricolore en panne au carrefour", "Le feu est éteint depuis ce matin, le carrefour est très dangereux aux heures de pointe.", "signalisation", "elevee", "resolue", "Océan", 5, 0, 22, 1],
    /* 6 */ ["Plusieurs lampadaires éteints sur le boulevard", "Une dizaine de lampadaires ne fonctionnent plus sur le boulevard principal.", "eclairage", "moyenne", "resolue", "Océan", 6, 1, 20, 6],
    /* 7 */ ["Avaloir bouché, la rue est inondée", "Après la pluie l'eau stagne dans la rue car l'avaloir est complètement bouché.", "assainissement", "elevee", "resolue", "Takaddoum", 7, 4, 18, 2],
    /* 8 */ ["Poubelles débordantes devant l'école", "Les conteneurs ne sont pas vidés assez souvent et débordent sur le trottoir.", "proprete", "faible", "resolue", "Takaddoum", 8, 2, 17, 3],
    /* 9 */ ["Trottoir cassé difficile pour les poussettes", "Les dalles du trottoir sont soulevées, impossible de passer avec une poussette.", "voirie", "moyenne", "resolue", "Yacoub El Mansour", 9, 0, 15, 9],
    /* 10 */ ["Panneau stop arraché à l'intersection", "Le panneau stop a été arraché, les voitures ne s'arrêtent plus à l'intersection.", "signalisation", "elevee", "resolue", "Yacoub El Mansour", 10, 0, 14, 2],
    /* 11 */ ["Pelouse du jardin public non entretenue", "L'herbe est très haute depuis des semaines dans le jardin public du quartier.", "espaces_verts", "faible", "resolue", "Hay Riad", 11, 3, 13, 7],
    /* 12 */ ["Décharge sauvage sur un terrain vague", "Des gravats et des déchets ménagers sont déposés sur le terrain vague près de la mosquée.", "proprete", "moyenne", "resolue", "Hay Riad", 12, 2, 12, 6],
    /* 13 */ ["Gros trou dans la chaussée avenue Hassan II", "Un trou de la taille d'une roue s'est formé sur la voie de droite de l'avenue.", "voirie", "elevee", "en_cours", "Hassan", 13, 0, 8, 0],
    /* 14 */ ["Chaussée dégradée près de l'école", "Le revêtement est très abîmé avec un trou dangereux devant l'école avenue Hassan II.", "voirie", "elevee", "en_cours", "Hassan", 14, 0, 7, 0],
    /* 15 */ ["Trou dangereux pour les motos avenue Hassan II", "Un trou profond sur l'avenue Hassan II, très dangereux pour les deux-roues.", "voirie", "elevee", "nouvelle", "Hassan", 15, null, 3, 0],
    /* 16 */ ["Lampadaire qui clignote sur la place", "Le lampadaire de la place clignote en permanence et s'éteint par moments.", "eclairage", "faible", "resolue", "Médina", 16, 1, 9, 5],
    /* 17 */ ["Rue complètement sombre la nuit", "Aucun éclairage dans la ruelle, les habitants se sentent en insécurité le soir.", "eclairage", "moyenne", "nouvelle", "Médina", 17, null, 2, 0],
    /* 18 */ ["Conteneur à verre cassé", "Le conteneur à verre est brisé et des morceaux de verre dépassent sur le trottoir.", "proprete", "faible", "nouvelle", "Souissi", 18, null, 2, 0],
    /* 19 */ ["Odeur d'égout nauséabonde", "Une forte odeur d'égout se dégage d'une bouche d'égout devant les habitations.", "assainissement", "moyenne", "resolue", "Océan", 19, 4, 6, 4],
    /* 20 */ ["Câble électrique tombé au sol", "Un câble électrique pend d'un poteau et touche presque le sol, danger pour les passants.", "eclairage", "elevee", "nouvelle", "Agdal", 0, null, 1, 0],
    /* 21 */ ["Fuite d'eau devant l'immeuble", "Une fuite d'eau régulière sort du sol devant l'entrée de l'immeuble.", "assainissement", "elevee", "nouvelle", "Hassan", 1, null, 1, 0],
    /* 22 */ ["Débordement d'égout rue Moulay Ismail", "L'égout déborde et l'eau sale se répand dans toute la rue Moulay Ismail.", "assainissement", "elevee", "en_cours", "Takaddoum", 2, 4, 5, 0],
    /* 23 */ ["Eaux usées dans la rue Moulay Ismail", "Des eaux usées coulent dans la rue Moulay Ismail, odeur insupportable et risque sanitaire.", "assainissement", "elevee", "nouvelle", "Takaddoum", 3, null, 4, 0],
    /* 24 */ ["Égout bouché, inondation rue Moulay Ismail", "L'égout est bouché et la rue Moulay Ismail est inondée d'eaux sales.", "assainissement", "elevee", "nouvelle", "Takaddoum", 4, null, 2, 0],
    /* 25 */ ["Banc cassé dans un jardin privé", "Le banc du jardin de la résidence est cassé, il faudrait le remplacer.", "espaces_verts", "faible", "rejetee", "Souissi", 5, 3, 11, 0],
    /* 26 */ ["Déchets dans une cour privée", "Des déchets s'accumulent dans la cour intérieure d'un immeuble privé.", "proprete", "faible", "rejetee", "Océan", 6, 2, 10, 0],
    /* 27 */ ["Marquage du passage piéton effacé devant l'école", "Les bandes du passage piéton devant l'école sont presque invisibles.", "signalisation", "moyenne", "resolue", "Yacoub El Mansour", 7, 0, 4, 2],
    /* 28 */ ["Branches d'arbre sur le trottoir", "Après le vent, de grosses branches bloquent le trottoir devant le parc.", "espaces_verts", "moyenne", "nouvelle", "Hay Riad", 8, null, 1, 0],
    /* 29 */ ["Dos d'âne manquant devant l'école", "Les voitures roulent très vite devant l'école, il faudrait un ralentisseur.", "signalisation", "moyenne", "nouvelle", "Agdal", 9, null, 1, 0]
  ];

  const CENTRES = {
    "Agdal": [-6.8498, 33.9930], "Hassan": [-6.8326, 34.0209], "Océan": [-6.8480, 34.0300],
    "Souissi": [-6.8250, 33.9850], "Yacoub El Mansour": [-6.8800, 33.9970], "Takaddoum": [-6.8650, 34.0070],
    "Hay Riad": [-6.8750, 33.9650], "Médina": [-6.8360, 34.0310]
  };

  const DOUBLONS = { 14: 13, 15: 13, 23: 22, 24: 22 };      // doublon -> réclamation d'origine
  const ids = T.map(() => new ObjectId());

  const claims = T.map((t, i) => {
    const [titre, description, cat, urg, statut, quartier, ci, ai, jours, dur] = t;
    const created = ago(jours);
    const agent = ai === null ? null : agentIds[ai];
    const c = CENTRES[quartier];

    const historique = [{ statut: "nouvelle", date: created, par: citIds[ci], note: "Réclamation déposée" }];
    let resolution = null;
    if (statut === "en_cours" || statut === "resolue") {
      historique.push({ statut: "en_cours", date: new Date(created.getTime() + DAY), par: agent,
                        note: "Prise en charge par le service concerné" });
    }
    if (statut === "resolue") {
      resolution = new Date(created.getTime() + dur * DAY);
      historique.push({ statut: "resolue", date: resolution, par: agent, note: "Intervention terminée" });
    }
    if (statut === "rejetee") {
      historique.push({ statut: "rejetee", date: new Date(created.getTime() + DAY), par: agent,
                        note: "Hors compétence communale (propriété privée)" });
    }

    const dup = DOUBLONS[i];
    return {
      reference: "REC-2026-" + String(i + 1).padStart(4, "0"),
      titre, description,
      categorie: cat, urgence: urg, statut, quartier,
      citoyen_id: citIds[ci],
      agent_id: agent,
      localisation: { type: "Point",
                      coordinates: [Number((c[0] + ((i * 7) % 11 - 5) * 0.0003).toFixed(5)),
                                    Number((c[1] + ((i * 5) % 9 - 4) * 0.0003).toFixed(5))] },
      photos: i % 3 === 0 ? ["photos/REC-2026-" + String(i + 1).padStart(4, "0") + "_1.jpg"] : [],
      historique,
      ia: {
        categorie_predite: cat,
        confiance: Number((0.62 + ((i * 13) % 35) / 100).toFixed(2)),
        urgence_estimee: (i % 7 === 3 && urg === "elevee") ? "moyenne" : urg,
        doublon_de: dup !== undefined ? ids[dup] : null,
        score_similarite: dup !== undefined ? Number((0.78 + ((i * 3) % 15) / 100).toFixed(2)) : null
      },
      nb_soutiens: NumberInt(i === 13 || i === 22 ? 2 : 0),
      date_creation: created,
      date_resolution: resolution,
      _id: ids[i]
    };
  });
  dbr.claims.insertMany(claims);

  // ------------------------------------------------------------ commentaires
  const TXT_AGENT = {
    voirie: "Équipe de voirie programmée, intervention sous 48 h.",
    eclairage: "Un technicien est envoyé pour vérifier l'alimentation électrique.",
    proprete: "Un camion de collecte est planifié sur ce secteur.",
    espaces_verts: "Les jardiniers interviendront cette semaine.",
    assainissement: "Un hydrocureur est dépêché sur place.",
    signalisation: "Le matériel de signalisation est commandé, pose prévue rapidement."
  };
  const comments = [];
  claims.forEach((cl, i) => {
    const ai = T[i][7];
    if (ai !== null) {
      comments.push({ claim_id: cl._id, auteur_id: agentIds[ai], texte: TXT_AGENT[cl.categorie],
                      date: new Date(cl.date_creation.getTime() + DAY + 2 * 3600000) });
    }
    if (cl.statut === "resolue") {
      comments.push({ claim_id: cl._id, auteur_id: citIds[T[i][6]], texte: "Merci, le problème est réglé.",
                      date: new Date(cl.date_resolution.getTime() + 3 * 3600000) });
    }
    if (DOUBLONS[i] !== undefined) {
      comments.push({ claim_id: cl._id, auteur_id: citIds[T[i][6]], texte: "Je confirme, le même problème existe toujours.",
                      date: new Date(cl.date_creation.getTime() + 6 * 3600000) });
    }
  });
  dbr.comments.insertMany(comments);

  // ------------------------------------------------------------ évaluations (réclamations résolues)
  const NOTES = [5, 4, 5, 3, 5, 4, 3, 5, 4, 2, 5, 3, 4, 5, 4, 5];
  const AVIS = ["Très rapide, merci !", "Bon travail", "Parfait", "Un peu long mais résolu", "Excellent service",
                "Satisfait", "Réparation provisoire seulement", "Intervention efficace", "Correct", "Trop de délai",
                "Très réactif", "Moyen", "Bien", "Super", "Merci à l'équipe", "Rien à dire"];
  const ratings = claims.filter(c => c.statut === "resolue").map((cl, k) => ({
    claim_id: cl._id, citoyen_id: cl.citoyen_id, note: NOTES[k], commentaire: AVIS[k],
    date: new Date(cl.date_resolution.getTime() + DAY)
  }));
  dbr.ratings.insertMany(ratings);

  // ------------------------------------------------------------ journal d'accès
  const m = min => new Date(BASE.getTime() + min * 60000);
  // [email, action, succès, ip, minutes]
  const L = [
    ["omar.tazi@exemple.ma", "login", false, "41.250.12.8", 10],
    ["omar.tazi@exemple.ma", "login", false, "41.250.12.8", 11],
    ["omar.tazi@exemple.ma", "login", false, "41.250.12.8", 12],
    ["omar.tazi@exemple.ma", "login", false, "41.250.12.8", 13],
    ["omar.tazi@exemple.ma", "login", false, "41.250.12.8", 14],
    ["omar.tazi@exemple.ma", "login", true,  "105.157.33.2", 600],
    ["admin@commune.ma",    "login", false, "197.230.4.77", 120],
    ["admin@commune.ma",    "login", false, "197.230.4.77", 121],
    ["admin@commune.ma",    "login", false, "197.230.4.77", 122],
    ["admin@commune.ma",    "login", true,  "105.157.10.1", 480],
    ["inconnu@test.com",    "login", false, "185.220.101.4", 300],
    ["fatima.benali@exemple.ma", "login", true, "105.157.20.5", 30],
    ["youssef.elamrani@exemple.ma", "login", true, "105.157.21.9", 45],
    ["salma.chraibi@exemple.ma", "login", true, "105.157.22.3", 60],
    ["khadija.alaoui@exemple.ma", "login", true, "196.200.4.11", 75],
    ["mehdi.bennani@exemple.ma", "login", true, "196.200.4.12", 90],
    ["imane.idrissi@exemple.ma", "login", true, "41.140.8.2", 105],
    ["hamza.fassi@exemple.ma", "login", true, "41.140.8.3", 130],
    ["rachid.naciri@commune.ma", "login", true, "10.0.0.15", 20],
    ["sanaa.lamrani@commune.ma", "login", true, "10.0.0.16", 25],
    ["said.guerraoui@commune.ma", "login", true, "10.0.0.17", 28],
    ["youssef.elamrani@exemple.ma", "acces_refuse", false, "105.157.21.9", 50],
    ["salma.chraibi@exemple.ma", "acces_refuse", false, "105.157.22.3", 66],
    ["fatima.benali@exemple.ma", "creation_reclamation", true, "105.157.20.5", 35],
    ["khadija.alaoui@exemple.ma", "creation_reclamation", true, "196.200.4.11", 80],
    ["hamza.fassi@exemple.ma", "creation_reclamation", true, "41.140.8.3", 135],
    ["rachid.naciri@commune.ma", "changement_statut", true, "10.0.0.15", 200],
    ["sanaa.lamrani@commune.ma", "changement_statut", true, "10.0.0.16", 210],
    ["said.guerraoui@commune.ma", "changement_statut", true, "10.0.0.17", 220],
    ["fatima.benali@exemple.ma", "logout", true, "105.157.20.5", 240]
  ];
  dbr.access_logs.insertMany(L.map(([email, action, succes, ip, min]) => ({
    user_id: U[email] ? U[email]._id : null, email, action, succes, ip, date: m(min)
  })));

  print("Données de test insérées :");
  ["users", "categories", "claims", "comments", "ratings", "access_logs"]
    .forEach(c => print("  " + c + " : " + dbr[c].countDocuments()));
})();
