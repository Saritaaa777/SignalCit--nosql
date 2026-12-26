"""Connexions aux deux bases : MongoDB (principale) et Neo4j (graphe des doublons)."""
import logging
import os

from pymongo import MongoClient

log = logging.getLogger("reclamations")

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=3000)
db = client[os.getenv("MONGO_DB", "reclamations_citoyennes")]

NEO4J_URI = os.getenv("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER = os.getenv("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "motdepasse123")

_driver = None


def neo4j_driver():
    """Retourne le driver Neo4j, ou None si Neo4j n'est pas disponible."""
    global _driver
    if _driver is None:
        try:
            from neo4j import GraphDatabase
            _driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD),
                                           connection_timeout=2)
        except Exception as e:                       # noqa: BLE001
            log.warning("Neo4j indisponible : %s", e)
            return None
    return _driver


def graph_run(query: str, **params):
    """Exécute une requête Cypher. Renvoie la liste des lignes, ou None si Neo4j est injoignable."""
    drv = neo4j_driver()
    if drv is None:
        return None
    try:
        with drv.session() as s:
            return [r.data() for r in s.run(query, **params)]
    except Exception as e:                           # noqa: BLE001
        log.warning("Requête Neo4j échouée : %s", e)
        return None


def sync_claim_to_graph(ref, titre, categorie, urgence, statut, quartier, citoyen_nom,
                        doublon_ref=None, score=None):
    """Reflète une nouvelle réclamation dans le graphe (silencieux si Neo4j est absent)."""
    graph_run(
        """
        MATCH (k:Categorie {code: $categorie})-[:GEREE_PAR]->(s:Service)
        MERGE (q:Quartier {nom: $quartier})
        MERGE (c:Citoyen {nom: $citoyen})
        MERGE (r:Reclamation {ref: $ref})
          SET r.titre = $titre, r.categorie = $categorie, r.urgence = $urgence, r.statut = $statut
        MERGE (r)-[:SITUEE_DANS]->(q)
        MERGE (r)-[:RELEVE_DE]->(s)
        MERGE (r)-[:DE_CATEGORIE]->(k)
        MERGE (c)-[:A_SIGNALE]->(r)
        """,
        ref=ref, titre=titre, categorie=categorie, urgence=urgence, statut=statut,
        quartier=quartier, citoyen=citoyen_nom,
    )
    if doublon_ref:
        graph_run(
            """
            MATCH (a:Reclamation {ref: $a}), (b:Reclamation {ref: $b})
            MERGE (a)-[d:DOUBLON_DE]->(b) SET d.score = $score
            """,
            a=ref, b=doublon_ref, score=score,
        )


def sync_status_to_graph(ref, statut):
    graph_run("MATCH (r:Reclamation {ref: $ref}) SET r.statut = $statut", ref=ref, statut=statut)
