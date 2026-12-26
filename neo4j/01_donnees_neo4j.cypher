// =====================================================================
// 01_donnees_neo4j.cypher : modèle graphe (réclamations, doublons, quartiers, services)
// Exécution :
//   docker exec -i reclamations-neo4j cypher-shell -u neo4j -p motdepasse123 -f /scripts/01_donnees_neo4j.cypher
// (ou copier/coller dans Neo4j Browser : http://localhost:7474)
//
// Modèle :
//   (Citoyen)-[:A_SIGNALE]->(Reclamation)
//   (Reclamation)-[:SITUEE_DANS]->(Quartier)
//   (Reclamation)-[:DE_CATEGORIE]->(Categorie)-[:GEREE_PAR]->(Service)
//   (Reclamation)-[:RELEVE_DE]->(Service)
//   (Reclamation)-[:DOUBLON_DE {score}]->(Reclamation)   <- détecté par l'IA
//   (Quartier)-[:ADJACENT_A]->(Quartier)
// Les références REC-2026-xxxx sont identiques à celles de MongoDB.
// =====================================================================

MATCH (n) DETACH DELETE n;

CREATE CONSTRAINT rec_ref IF NOT EXISTS FOR (r:Reclamation) REQUIRE r.ref IS UNIQUE;
CREATE CONSTRAINT quartier_nom IF NOT EXISTS FOR (q:Quartier) REQUIRE q.nom IS UNIQUE;
CREATE CONSTRAINT service_nom IF NOT EXISTS FOR (s:Service) REQUIRE s.nom IS UNIQUE;
CREATE CONSTRAINT categorie_code IF NOT EXISTS FOR (k:Categorie) REQUIRE k.code IS UNIQUE;
CREATE CONSTRAINT citoyen_id IF NOT EXISTS FOR (c:Citoyen) REQUIRE c.id IS UNIQUE;

// ---- Services et catégories
UNWIND [["voirie","Voirie"],["signalisation","Voirie"],["eclairage","Éclairage public"],
        ["proprete","Propreté"],["espaces_verts","Espaces verts"],["assainissement","Eau et assainissement"]] AS c
MERGE (s:Service {nom: c[1]})
MERGE (k:Categorie {code: c[0]})
MERGE (k)-[:GEREE_PAR]->(s);

// ---- Quartiers
UNWIND ["Agdal","Hassan","Océan","Souissi","Yacoub El Mansour","Takaddoum","Hay Riad","Médina"] AS n
MERGE (:Quartier {nom: n});

// ---- Adjacence des quartiers
UNWIND [["Agdal","Souissi"],["Agdal","Hassan"],["Agdal","Hay Riad"],["Hassan","Océan"],["Hassan","Médina"],
        ["Hassan","Takaddoum"],["Océan","Médina"],["Takaddoum","Yacoub El Mansour"],["Yacoub El Mansour","Hay Riad"]] AS p
MATCH (a:Quartier {nom: p[0]}), (b:Quartier {nom: p[1]})
MERGE (a)-[:ADJACENT_A]->(b);

// ---- Citoyens
WITH ["Fatima Benali","Youssef El Amrani","Salma Chraibi","Omar Tazi","Khadija Alaoui","Mehdi Bennani",
      "Imane Idrissi","Hamza Fassi","Nadia Lahlou","Anas Berrada","Soukaina Mansouri","Reda Kettani",
      "Meryem Sebti","Ayoub Zniber","Hajar Bouazza","Karim Skalli","Zineb Filali","Walid Hajji",
      "Asmae Ouazzani","Tarik Benjelloun"] AS noms
UNWIND range(0, size(noms) - 1) AS i
MERGE (:Citoyen {id: i, nom: noms[i]});

// ---- Réclamations : [index, titre, catégorie, urgence, statut, quartier, index citoyen]
UNWIND [
  [0,"Nid-de-poule dangereux avenue Fal Ould Oumeir","voirie","elevee","resolue","Agdal",0],
  [1,"Lampadaire éteint rue Ibn Sina","eclairage","moyenne","resolue","Agdal",1],
  [2,"Déchets accumulés près du marché","proprete","moyenne","resolue","Hassan",2],
  [3,"Fuite d'eau importante sur le trottoir","assainissement","elevee","resolue","Hassan",3],
  [4,"Arbre penché menaçant de tomber sur la route","espaces_verts","elevee","resolue","Souissi",4],
  [5,"Feu tricolore en panne au carrefour","signalisation","elevee","resolue","Océan",5],
  [6,"Plusieurs lampadaires éteints sur le boulevard","eclairage","moyenne","resolue","Océan",6],
  [7,"Avaloir bouché, la rue est inondée","assainissement","elevee","resolue","Takaddoum",7],
  [8,"Poubelles débordantes devant l'école","proprete","faible","resolue","Takaddoum",8],
  [9,"Trottoir cassé difficile pour les poussettes","voirie","moyenne","resolue","Yacoub El Mansour",9],
  [10,"Panneau stop arraché à l'intersection","signalisation","elevee","resolue","Yacoub El Mansour",10],
  [11,"Pelouse du jardin public non entretenue","espaces_verts","faible","resolue","Hay Riad",11],
  [12,"Décharge sauvage sur un terrain vague","proprete","moyenne","resolue","Hay Riad",12],
  [13,"Gros trou dans la chaussée avenue Hassan II","voirie","elevee","en_cours","Hassan",13],
  [14,"Chaussée dégradée près de l'école","voirie","elevee","en_cours","Hassan",14],
  [15,"Trou dangereux pour les motos avenue Hassan II","voirie","elevee","nouvelle","Hassan",15],
  [16,"Lampadaire qui clignote sur la place","eclairage","faible","resolue","Médina",16],
  [17,"Rue complètement sombre la nuit","eclairage","moyenne","nouvelle","Médina",17],
  [18,"Conteneur à verre cassé","proprete","faible","nouvelle","Souissi",18],
  [19,"Odeur d'égout nauséabonde","assainissement","moyenne","resolue","Océan",19],
  [20,"Câble électrique tombé au sol","eclairage","elevee","nouvelle","Agdal",0],
  [21,"Fuite d'eau devant l'immeuble","assainissement","elevee","nouvelle","Hassan",1],
  [22,"Débordement d'égout rue Moulay Ismail","assainissement","elevee","en_cours","Takaddoum",2],
  [23,"Eaux usées dans la rue Moulay Ismail","assainissement","elevee","nouvelle","Takaddoum",3],
  [24,"Égout bouché, inondation rue Moulay Ismail","assainissement","elevee","nouvelle","Takaddoum",4],
  [25,"Banc cassé dans un jardin privé","espaces_verts","faible","rejetee","Souissi",5],
  [26,"Déchets dans une cour privée","proprete","faible","rejetee","Océan",6],
  [27,"Marquage du passage piéton effacé devant l'école","signalisation","moyenne","resolue","Yacoub El Mansour",7],
  [28,"Branches d'arbre sur le trottoir","espaces_verts","moyenne","nouvelle","Hay Riad",8],
  [29,"Dos d'âne manquant devant l'école","signalisation","moyenne","nouvelle","Agdal",9]
] AS r
MATCH (q:Quartier {nom: r[5]}), (k:Categorie {code: r[2]})-[:GEREE_PAR]->(s:Service), (c:Citoyen {id: r[6]})
CREATE (x:Reclamation {ref: "REC-2026-" + right("000" + toString(r[0] + 1), 4),
                       titre: r[1], categorie: r[2], urgence: r[3], statut: r[4]})
CREATE (x)-[:SITUEE_DANS]->(q), (x)-[:RELEVE_DE]->(s), (x)-[:DE_CATEGORIE]->(k), (c)-[:A_SIGNALE]->(x);

// ---- Doublons détectés par l'IA : [index doublon, index original, score de similarité]
UNWIND [[14,13,0.90],[15,13,0.78],[23,22,0.87],[24,22,0.90]] AS d
MATCH (a:Reclamation {ref: "REC-2026-" + right("000" + toString(d[0] + 1), 4)}),
      (b:Reclamation {ref: "REC-2026-" + right("000" + toString(d[1] + 1), 4)})
CREATE (a)-[:DOUBLON_DE {score: d[2]}]->(b);

// ---- Contrôle
MATCH (n) RETURN labels(n)[0] AS type, count(*) AS nb ORDER BY nb DESC;
