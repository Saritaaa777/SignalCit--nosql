// =====================================================================
// 02_requetes_neo4j.cypher : 6 requêtes métier sur le graphe
// Exécution :
//   docker exec -i reclamations-neo4j cypher-shell -u neo4j -p motdepasse123 -f /scripts/02_requetes_neo4j.cypher
// =====================================================================

// N1 - Agent : retrouver tous les signalements d'un même événement
// Besoin : "Quelles réclamations concernent le même problème que REC-2026-0014 ?"
// Le parcours de longueur variable [*1..] suit les liens de doublon dans les deux sens.
MATCH (r:Reclamation {ref: "REC-2026-0014"})-[:DOUBLON_DE*1..]-(x:Reclamation)
RETURN DISTINCT x.ref AS reference, x.titre AS titre, x.statut AS statut
ORDER BY reference;

// N2 - Admin : clusters de doublons
// Besoin : "Quelles sont les réclamations les plus signalées (avec leurs doublons) ?"
MATCH (d:Reclamation)-[s:DOUBLON_DE]->(o:Reclamation)
RETURN o.ref AS original, o.titre AS titre, count(d) AS nb_doublons,
       collect(d.ref) AS doublons, round(avg(s.score) * 100) / 100 AS similarite_moyenne
ORDER BY nb_doublons DESC;

// N3 - Admin : quartiers les plus touchés par des problèmes urgents non résolus
MATCH (r:Reclamation)-[:SITUEE_DANS]->(q:Quartier)
WHERE r.urgence = "elevee" AND r.statut IN ["nouvelle", "en_cours"]
RETURN q.nom AS quartier, count(r) AS urgentes_ouvertes
ORDER BY urgentes_ouvertes DESC;

// N4 - Admin : charge de travail des services (réclamations non résolues)
MATCH (r:Reclamation)-[:RELEVE_DE]->(s:Service)
WHERE r.statut IN ["nouvelle", "en_cours"]
RETURN s.nom AS service, count(r) AS en_attente,
       sum(CASE WHEN r.urgence = "elevee" THEN 1 ELSE 0 END) AS dont_urgentes
ORDER BY en_attente DESC;

// N5 - Admin : propagation entre quartiers voisins
// Besoin : "Un même type de problème urgent touche-t-il deux quartiers voisins ?"
MATCH (q1:Quartier)-[:ADJACENT_A]-(q2:Quartier)
MATCH (r1:Reclamation)-[:SITUEE_DANS]->(q1), (r2:Reclamation)-[:SITUEE_DANS]->(q2)
WHERE q1.nom < q2.nom AND r1.categorie = r2.categorie AND r1.urgence = "elevee" AND r2.urgence = "elevee"
  AND r1.statut IN ["nouvelle", "en_cours"] AND r2.statut IN ["nouvelle", "en_cours"]
RETURN q1.nom AS quartier_1, q2.nom AS quartier_2, r1.categorie AS categorie, count(*) AS paires
ORDER BY paires DESC;

// N6 - Agent : citoyens qui ont signalé le même événement (pour les informer ensemble)
MATCH (c:Citoyen)-[:A_SIGNALE]->(r:Reclamation)-[:DOUBLON_DE]->(o:Reclamation)<-[:A_SIGNALE]-(c0:Citoyen)
RETURN o.ref AS evenement, c0.nom AS premier_declarant, collect(DISTINCT c.nom) AS autres_declarants
ORDER BY evenement;
