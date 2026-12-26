# Réclamations citoyennes 

MongoDB (base principale) + Neo4j (graphe des doublons) + IA (scikit-learn) + API FastAPI sécurisée (JWT, bcrypt, rôles) + frontend web.

## Structure
[![Architecture diagram of saritaaa777/signalcit--nosql](https://gitdiagram.com/saritaaa777/signalcit--nosql/diagram.png)](https://gitdiagram.com/saritaaa777/signalcit--nosql?utm_source=readme&utm_medium=picture)

```
docker-compose.yml          MongoDB 7 + Neo4j 5
mongo/
  01_creation.js            collections + validation JSON Schema + index
  donnees_test.js           données de test (livrable 3)
  requetes_metier.js        20 requêtes métier (livrable 3)
neo4j/
  01_donnees_neo4j.cypher   graphe de test
  02_requetes_neo4j.cypher  6 requêtes Cypher
app/
  main.py  security.py  ai.py  db.py   API + sécurité + IA
  static/index.html                    frontend
```

## Lancement

```bash
# 1. Bases de données
docker compose up -d

# 2. MongoDB : création puis données puis requêtes (dans cet ordre)
docker exec -i reclamations-mongo mongosh < mongo/01_creation.js
docker exec -i reclamations-mongo mongosh < mongo/donnees_test.js
docker exec -i reclamations-mongo mongosh < mongo/requetes_metier.js

# 3. Neo4j (ou copier/coller dans Neo4j Browser : http://localhost:7474, neo4j / motdepasse123)
docker exec -i reclamations-neo4j cypher-shell -u neo4j -p motdepasse123 -f /scripts/01_donnees_neo4j.cypher
docker exec -i reclamations-neo4j cypher-shell -u neo4j -p motdepasse123 -f /scripts/02_requetes_neo4j.cypher

# 4. Application
cd app
python -m venv venv && source venv/bin/activate      # Windows : venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload
```

Ouvrir http://localhost:8000 (application) ou http://localhost:8000/docs (Swagger).

> Si `docker exec ... mongosh < fichier` pose problème sous Windows PowerShell, utiliser :
> `docker exec reclamations-mongo mongosh --file /scripts/01_creation.js` (le dossier `mongo/` est monté dans `/scripts`).

## Comptes de test (mot de passe : `Password123!`)

| Rôle | E-mail |
|---|---|
| Administrateur | admin@commune.ma |
| Agent voirie | rachid.naciri@commune.ma |
| Agent éclairage | sanaa.lamrani@commune.ma |
| Citoyen | fatima.benali@exemple.ma |

## Sécurité (pour le rapport)

- Mots de passe hachés avec **bcrypt** ; authentification par **JWT** (8 h).
- **3 rôles** (citoyen / agent / admin) vérifiés côté serveur ; un agent ne voit que les catégories de son service.
- **Protection contre l'injection** : modèles Pydantic typés (un `{"$ne": null}` à la place d'un e-mail est rejeté en 422) et validation JSON Schema côté MongoDB.
- **Journalisation** dans `access_logs` (connexions, refus, actions sensibles), purge TTL à 180 jours.
- **Anti force brute** : 5 échecs en 10 min = blocage temporaire (HTTP 429).

## Module IA (pour le rapport)

| Fonction | Méthode | Entrée | Sortie / stockage |
|---|---|---|---|
| Classer par thème | TF-IDF + régression logistique | titre + description | `ia.categorie_predite`, `ia.confiance` |
| Estimer l'urgence | règles à mots-clés pondérés (explicables) | texte + catégorie | `ia.urgence_estimee` |
| Détecter les doublons | similarité cosinus TF-IDF + distance GPS ≤ 500 m | texte + position | `ia.doublon_de`, `ia.score_similarite` + relation `DOUBLON_DE` dans Neo4j |

## Captures

### Tableau de bord administrateur
Indicateurs calculés en direct par agrégation MongoDB : volume, taux de résolution, délai moyen, satisfaction.

![Tableau de bord](captures/capture1.png)

### Carte des quartiers et statistiques
Quartiers les plus touchés, répartition par catégorie, délais face à l'objectif et agents les plus actifs.

![Carte des quartiers](captures/capture2.png)

### Doublons détectés par l'IA
Signalements regroupés par l'IA : même catégorie, moins de 500 m, texte très proche. Le score de similarité est aussi stocké dans Neo4j (relation DOUBLON_DE).

![Doublons détectés](captures/capture4.png)
